import {
  MODEL_PUBLIC_PATH,
  ModelAssetLoader,
  evictStaleModelCaches,
  formatBackgroundRemovalError,
  type ModelAssetStats,
} from '@/lib/image/modelLoader';

type WorkerRequest =
  | {
      type: 'preload';
      id: number;
      model: 'isnet_quint8' | 'isnet_fp16';
      device: 'cpu' | 'gpu';
    }
  | {
      type: 'segment';
      id: number;
      rgbaBuffer: ArrayBuffer;
      width: number;
      height: number;
      model: 'isnet_quint8' | 'isnet_fp16';
      device: 'cpu' | 'gpu';
    };

type WorkerResponse =
  | {
      type: 'progress';
      id: number;
      stage: 'prepare' | 'download' | 'segment' | 'finalize';
      key: string;
      current: number;
      total: number;
    }
  | {
      type: 'preloaded';
      id: number;
      stats: ModelAssetStats;
    }
  | {
      type: 'result';
      id: number;
      rgbaBuffer: ArrayBuffer;
      width: number;
      height: number;
      stats: ModelAssetStats;
    }
  | {
      type: 'error';
      id: number;
      message: string;
      rawMessage: string;
    };

interface WorkerGlobalLike {
  fetch: typeof fetch;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse, transfer?: Transferable[]) => void;
}

const workerSelf = globalThis as unknown as WorkerGlobalLike;
const nativeWorkerFetch = workerSelf.fetch.bind(globalThis);
const assetLoader = new ModelAssetLoader({
  publicPath: MODEL_PUBLIC_PATH,
  rawFetch: (input, init) => nativeWorkerFetch(input, init),
});

let activeJobId = 0;
let activeAbortController: AbortController | null = null;
let bgRemovalModulePromise: Promise<typeof import('@imgly/background-removal')> | null = null;
let staleEvicted = false;

// Scope worker-only fetch cleanly to our versioned ModelAssetLoader (never touches main-thread window.fetch)
workerSelf.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const signal = activeAbortController?.signal;
  const nextInit: RequestInit | undefined =
    signal && !init?.signal ? { ...init, signal } : init;
  return assetLoader.fetchAssetResponse(input, nextInit);
};

function getBgRemovalModule() {
  if (!bgRemovalModulePromise) {
    bgRemovalModulePromise = import('@imgly/background-removal');
  }
  return bgRemovalModulePromise;
}

function makeProgressConfig(
  model: 'isnet_quint8' | 'isnet_fp16',
  device: 'cpu' | 'gpu'
) {
  return {
    publicPath: MODEL_PUBLIC_PATH,
    model,
    device,
    output: { format: 'image/x-rgba8' as const, quality: 1 },
    progress: (key: string, current: number, total: number) => {
      const stage: 'prepare' | 'download' | 'segment' | 'finalize' = key.startsWith('fetch:')
        ? 'download'
        : key.startsWith('compute:encode')
          ? 'finalize'
          : key.startsWith('compute:')
            ? 'segment'
            : 'prepare';
      workerSelf.postMessage({
        type: 'progress',
        id: activeJobId,
        stage,
        key,
        current,
        total,
      });
    },
  };
}

workerSelf.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  void (async () => {
    activeJobId = msg.id;
    activeAbortController = new AbortController();

    try {
      if (!staleEvicted) {
        staleEvicted = true;
        await evictStaleModelCaches();
      }

      // Warm manifest first with bounded retries so @imgly never trips over stale/corrupt metadata
      await assetLoader.ensureManifest(activeAbortController.signal);
      const { preload, removeBackground } = await getBgRemovalModule();

      if (msg.type === 'preload') {
        await preload(makeProgressConfig(msg.model, msg.device));
        workerSelf.postMessage({
          type: 'preloaded',
          id: msg.id,
          stats: { ...assetLoader.stats },
        });
        return;
      }

      const rawBlob = new Blob([msg.rgbaBuffer], {
        type: `image/x-rgba8;width=${msg.width};height=${msg.height}`,
      });
      const outBlob = await removeBackground(rawBlob, makeProgressConfig(msg.model, msg.device));
      const outBuf = await outBlob.arrayBuffer();

      workerSelf.postMessage(
        {
          type: 'result',
          id: msg.id,
          rgbaBuffer: outBuf,
          width: msg.width,
          height: msg.height,
          stats: { ...assetLoader.stats },
        },
        [outBuf]
      );
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      workerSelf.postMessage({
        type: 'error',
        id: msg.id,
        message: formatBackgroundRemovalError(err),
        rawMessage,
      });
    } finally {
      activeAbortController = null;
    }
  })();
};
