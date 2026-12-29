'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  Camera,
  Check,
  ChevronLeft,
  Circle,
  Image as ImageIcon,
  Loader2,
  Pencil,
  RefreshCw,
  Tag,
  Zap,
} from 'lucide-react';
import { AppShell } from '@/components/shell/AppShell';
import { useWardrobeSession } from '@/components/providers/WardrobeSessionProvider';
import {
  getCaptureMaxDimension,
  processGarmentWithBackgroundRemoval,
  processOriginalGarmentFallback,
  validateGarmentFile,
  type ProcessedGarmentImage,
  type RemovalProgressInfo,
  type RemovalQualityMode,
} from '@/lib/image/pipeline';
import { saveGarment } from '@/lib/storage/wardrobeRepo';
import {
  FABRIC_OPTIONS,
  FIT_OPTIONS,
  PATTERN_OPTIONS,
  UNDERTONE_OPTIONS,
  VIBE_OPTIONS,
  type FabricType,
  type FitType,
  type GarmentCategory,
  type PatternType,
  type StyleVibe,
  type Undertone,
} from '@/types/wardrobe';

type AddStep = 'scan' | 'processing' | 'review';
type CameraState = 'idle' | 'requesting' | 'active' | 'denied' | 'unavailable';

export function AddGarmentView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { allowVisionTagging, setAllowVisionTagging, showStatusBanner } = useWardrobeSession();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const taggingAbortRef = useRef<AbortController | null>(null);
  const cameraRequestIdRef = useRef(0);
  const cameraInFlightRef = useRef<{ requestId: number; facing: 'environment' | 'user' } | null>(
    null
  );
  const scanSessionIdRef = useRef(0);

  const requestedCategory = searchParams.get('category');
  const initialCategory: GarmentCategory | '' =
    requestedCategory === 'top' || requestedCategory === 'bottom' ? requestedCategory : '';
  const requestedStep = searchParams.get('step');
  const initialStep: AddStep =
    requestedStep === 'processing' || requestedStep === 'review' ? requestedStep : 'scan';

  const qualityParam = searchParams.get('quality');
  const requestedQuality: RemovalQualityMode | undefined =
    qualityParam === 'fast' ? 'fast' : qualityParam === 'high' ? 'high' : undefined;
  const [step, setStep] = useState<AddStep>(initialStep);
  const [scanTab, setScanTab] = useState<'photo' | 'upload'>(
    searchParams.get('mode') === 'upload' ? 'upload' : 'photo'
  );

  // Camera state
  const [cameraState, setCameraState] = useState<CameraState>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  // Processing state
  const [sourceBlob, setSourceBlob] = useState<Blob | null>(null);
  const [sourcePreviewUrl, setSourcePreviewUrl] = useState<string | null>(null);
  const [processed, setProcessed] = useState<ProcessedGarmentImage | null>(null);
  const [processedPreviewUrl, setProcessedPreviewUrl] = useState<string | null>(null);
  const [processingError, setProcessingError] = useState<string | null>(null);
  const [segDone, setSegDone] = useState(false);
  const [segProgressLabel, setSegProgressLabel] = useState('Removing background');
  const [tagStageStatus, setTagStageStatus] = useState<'pending' | 'running' | 'done' | 'skipped'>(
    'pending'
  );

  // Tagging consent & optional owner passcode state
  const [consentPromptOpen, setConsentPromptOpen] = useState(false);
  const [ownerTokenInput, setOwnerTokenInput] = useState('');
  const [showPasscodeInput, setShowPasscodeInput] = useState(false);
  const [taggingBusy, setTaggingBusy] = useState(false);
  const [taggingNotice, setTaggingNotice] = useState<string | null>(null);

  // Review form state
  const [name, setName] = useState('');
  const [category, setCategory] = useState<GarmentCategory | ''>(initialCategory);
  const [colorHex, setColorHex] = useState('#D8B7B4');
  const [colorName, setColorName] = useState('Neutral');
  const [undertone, setUndertone] = useState<Undertone>('unknown');
  const [fabric, setFabric] = useState<FabricType>('unknown');
  const [fit, setFit] = useState<FitType>('unknown');
  const [pattern, setPattern] = useState<PatternType>('unknown');
  const [vibe, setVibe] = useState<StyleVibe>('unknown');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const stopCameraTracks = useCallback(() => {
    cameraRequestIdRef.current += 1;
    cameraInFlightRef.current = null;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
    setCameraState((prev) => (prev === 'active' || prev === 'requesting' ? 'idle' : prev));
  }, []);

  const cancelAllScannerWork = useCallback(() => {
    scanSessionIdRef.current += 1;
    abortRef.current?.abort();
    taggingAbortRef.current?.abort();
    stopCameraTracks();
    setTaggingBusy(false);
  }, [stopCameraTracks]);

  useEffect(() => {
    if (!consentPromptOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConsentPromptOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [consentPromptOpen]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stopCameraTracks();
      }
    };
    const onPageHide = () => {
      stopCameraTracks();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      cancelAllScannerWork();
    };
  }, [cancelAllScannerWork, stopCameraTracks]);

  useEffect(() => {
    return () => {
      if (sourcePreviewUrl) URL.revokeObjectURL(sourcePreviewUrl);
    };
  }, [sourcePreviewUrl]);

  useEffect(() => {
    return () => {
      if (processedPreviewUrl) URL.revokeObjectURL(processedPreviewUrl);
    };
  }, [processedPreviewUrl]);

  const waitForVideoDimensions = useCallback(
    async (
      video: HTMLVideoElement,
      stream: MediaStream,
      isStale: () => boolean
    ): Promise<void> => {
      const isRealStream =
        typeof MediaStream !== 'undefined' && stream instanceof MediaStream;
      if (!isRealStream) return;

      video.srcObject = stream;
      await video.play().catch(() => {});

      if (video.videoWidth > 0 && video.videoHeight > 0) return;

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = (ok: boolean, reason?: Error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeoutId);
          clearInterval(pollId);
          video.removeEventListener('loadedmetadata', checkReady);
          video.removeEventListener('loadeddata', checkReady);
          video.removeEventListener('canplay', checkReady);
          video.removeEventListener('resize', checkReady);
          if (ok) resolve();
          else reject(reason ?? new Error('Video preview returned empty dimensions.'));
        };

        const checkReady = () => {
          if (isStale()) {
            finish(false, new DOMException('Cancelled', 'AbortError'));
            return;
          }
          if (video.videoWidth > 0 && video.videoHeight > 0) {
            finish(true);
          }
        };

        const timeoutId = window.setTimeout(() => {
          const err = new Error('Camera stream produced no video frames.');
          err.name = 'NotReadableError';
          finish(false, err);
        }, 4000);
        const pollId = window.setInterval(checkReady, 80);

        video.addEventListener('loadedmetadata', checkReady);
        video.addEventListener('loadeddata', checkReady);
        video.addEventListener('canplay', checkReady);
        video.addEventListener('resize', checkReady);
        checkReady();
      });
    },
    []
  );

  const startCamera = useCallback(
    async (requestedFacing: 'environment' | 'user' = facingMode) => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraState('unavailable');
        setCameraError(
          'Browser camera API is unavailable here. Use Device Camera or Upload from Gallery below.'
        );
        return;
      }

      // Prevent duplicate concurrent initialization for the same facing mode
      if (cameraInFlightRef.current?.facing === requestedFacing) {
        return;
      }

      stopCameraTracks();
      const requestId = ++cameraRequestIdRef.current;
      cameraInFlightRef.current = { requestId, facing: requestedFacing };
      setCameraState('requesting');
      setCameraError(null);

      const constraintFallbacks: MediaStreamConstraints[] = [
        {
          video: {
            facingMode: { ideal: requestedFacing },
            width: { ideal: 1280 },
            height: { ideal: 1600 },
          },
          audio: false,
        },
        {
          video: {
            facingMode: { ideal: requestedFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        },
        {
          video: { facingMode: requestedFacing },
          audio: false,
        },
        {
          video: true,
          audio: false,
        },
      ];

      let acquiredStream: MediaStream | null = null;
      let lastError: unknown = null;

      try {
        for (const constraints of constraintFallbacks) {
          if (requestId !== cameraRequestIdRef.current) return;
          try {
            acquiredStream = await navigator.mediaDevices.getUserMedia(constraints);
            break;
          } catch (err) {
            lastError = err;
            const errName = err instanceof Error ? err.name : '';
            // Permission denial or complete absence of device shouldn't retry weaker constraints
            if (
              errName === 'NotAllowedError' ||
              errName === 'PermissionDeniedError' ||
              errName === 'SecurityError'
            ) {
              throw err;
            }
          }
        }

        if (!acquiredStream) {
          throw lastError ?? new Error('Unable to acquire camera stream.');
        }

        if (requestId !== cameraRequestIdRef.current) {
          for (const track of acquiredStream.getTracks()) {
            track.stop();
          }
          return;
        }

        if (videoRef.current) {
          await waitForVideoDimensions(
            videoRef.current,
            acquiredStream,
            () => requestId !== cameraRequestIdRef.current
          );
        }

        if (requestId !== cameraRequestIdRef.current) {
          for (const track of acquiredStream.getTracks()) {
            track.stop();
          }
          return;
        }

        streamRef.current = acquiredStream;

        const videoTrack = acquiredStream.getVideoTracks()[0];
        const caps =
          videoTrack && typeof videoTrack.getCapabilities === 'function'
            ? (videoTrack.getCapabilities() as { torch?: boolean })
            : undefined;
        setTorchSupported(Boolean(caps?.torch));

        if (navigator.mediaDevices.enumerateDevices) {
          const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
          if (requestId === cameraRequestIdRef.current) {
            const cams = devices.filter((d) => d.kind === 'videoinput');
            setHasMultipleCameras(cams.length > 1);
          }
        }

        if (requestId === cameraRequestIdRef.current) {
          setCameraState('active');
        }
      } catch (err) {
        if (acquiredStream) {
          for (const track of acquiredStream.getTracks()) {
            track.stop();
          }
        }
        if (requestId !== cameraRequestIdRef.current) return;

        const domName = err instanceof Error ? err.name : '';
        if (domName === 'NotAllowedError' || domName === 'PermissionDeniedError') {
          setCameraState('denied');
          setCameraError(
            'Camera permission was denied. Enable camera access in browser settings and tap Retry Camera, or use Device Camera / Gallery below.'
          );
        } else if (domName === 'NotReadableError' || domName === 'TrackStartError') {
          setCameraState('unavailable');
          setCameraError(
            'Camera is busy or produced no video frames. Close other camera apps and tap Retry Camera, or use Device Camera / Gallery.'
          );
        } else if (domName === 'OverconstrainedError') {
          setCameraState('unavailable');
          setCameraError(
            'Camera resolution constraints are unsupported here. Tap Retry Camera or use Device Camera / Gallery.'
          );
        } else if (domName === 'NotFoundError' || domName === 'DevicesNotFoundError') {
          setCameraState('unavailable');
          setCameraError(
            'No camera device was detected. Upload a photo from your gallery or try Device Camera.'
          );
        } else {
          setCameraState('unavailable');
          setCameraError(
            'Unable to start live camera preview. Tap Retry Camera or use Device Camera / Gallery.'
          );
        }
      } finally {
        if (cameraInFlightRef.current?.requestId === requestId) {
          cameraInFlightRef.current = null;
        }
      }
    },
    [facingMode, stopCameraTracks, waitForVideoDimensions]
  );

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const applyProcessedResult = useCallback(
    (result: ProcessedGarmentImage, suggestedName?: string) => {
      const nextUrl = URL.createObjectURL(result.imageBlob);
      setProcessed(result);
      setProcessedPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
      setColorHex(result.colorHex);
      setColorName(result.colorName);
      setUndertone(result.undertone);
      if (suggestedName && !name) {
        setName(suggestedName.slice(0, 40));
      }
    },
    [name]
  );

  const runServerVisionTagging = useCallback(
    async (taggingBlob: Blob, sessionId: number, passcodeOverride?: string) => {
      if (sessionId !== scanSessionIdRef.current) return;
      taggingAbortRef.current?.abort();
      const tagController = new AbortController();
      taggingAbortRef.current = tagController;

      setTaggingBusy(true);
      setTagStageStatus('running');
      setTaggingNotice(null);

      try {
        const form = new FormData();
        form.append('image', new File([taggingBlob], 'garment.jpg', { type: 'image/jpeg' }));
        if (category) form.append('categoryHint', category);

        const headers: Record<string, string> = {};
        const token = (passcodeOverride ?? ownerTokenInput).trim();
        if (token) {
          headers['x-wardrobe-token'] = token;
        }

        const res = await fetch('/api/scan-garment', {
          method: 'POST',
          body: form,
          headers,
          signal: tagController.signal,
        });

        // Stale/cancelled response guard
        if (tagController.signal.aborted || sessionId !== scanSessionIdRef.current) {
          return;
        }

        const data = (await res.json().catch(() => null)) as
          | {
              error?: string;
              tags?: {
                name: string;
                category: GarmentCategory;
                colorHex: string;
                colorName: string;
                undertone: Undertone;
                fabric: FabricType;
                fit: FitType;
                pattern: PatternType;
                vibe: StyleVibe;
                notes: string;
              };
              message?: string;
            }
          | null;

        if (sessionId !== scanSessionIdRef.current) return;

        if (!res.ok || !data?.tags) {
          setTagStageStatus('skipped');
          if (res.status === 401 && data?.error === 'OWNER_AUTH_REQUIRED') {
            setShowPasscodeInput(true);
            setConsentPromptOpen(true);
          }
          setTaggingNotice(
            data?.message ?? 'Automatic details unavailable. Please confirm fields manually.'
          );
          return;
        }

        const t = data.tags;
        setName(t.name);
        setCategory(t.category);
        setColorName(t.colorName);
        if (t.undertone !== 'unknown') setUndertone(t.undertone);
        setFabric(t.fabric);
        setFit(t.fit);
        setPattern(t.pattern);
        setVibe(t.vibe);
        if (t.notes) setNotes(t.notes);
        setTagStageStatus('done');
        setTaggingNotice('Details prefilled. Review and adjust anything before saving.');
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (sessionId !== scanSessionIdRef.current) return;
        setTagStageStatus('skipped');
        setTaggingNotice('Network or tagging service unavailable. Complete details manually.');
      } finally {
        if (sessionId === scanSessionIdRef.current) {
          setTaggingBusy(false);
        }
      }
    },
    [category, ownerTokenInput]
  );

  const beginProcessingPipeline = useCallback(
    async (blob: Blob, suggestedName?: string, qualityOverride?: RemovalQualityMode) => {
      abortRef.current?.abort();
      taggingAbortRef.current?.abort();
      const sessionId = ++scanSessionIdRef.current;
      const controller = new AbortController();
      abortRef.current = controller;

      const srcUrl = URL.createObjectURL(blob);
      setSourceBlob(blob);
      setSourcePreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return srcUrl;
      });
      setProcessed(null);
      setProcessingError(null);
      setSegDone(false);
      setSegProgressLabel('Preparing photo...');
      setTagStageStatus('pending');
      setTaggingNotice(null);
      setStep('processing');

      try {
        const result = await processGarmentWithBackgroundRemoval(blob, {
          signal: controller.signal,
          qualityMode: qualityOverride ?? requestedQuality,
          onProgress: (info: RemovalProgressInfo) => {
            if (controller.signal.aborted || sessionId !== scanSessionIdRef.current) return;
            if (info.stage === 'download') {
              const pct =
                info.total > 0 ? Math.min(99, Math.round((info.current / info.total) * 100)) : null;
              setSegProgressLabel(
                pct !== null ? `Downloading model (${pct}%)` : 'Downloading model...'
              );
            } else if (info.stage === 'segment') {
              setSegProgressLabel('Isolating garment...');
            } else if (info.stage === 'finalize') {
              setSegProgressLabel('Finalizing cutout...');
            } else {
              setSegProgressLabel('Preparing photo...');
            }
          },
        });
        if (controller.signal.aborted || sessionId !== scanSessionIdRef.current) return;

        applyProcessedResult(result, suggestedName);
        setSegDone(true);

        if (allowVisionTagging && typeof navigator !== 'undefined' && navigator.onLine) {
          await runServerVisionTagging(result.taggingBlob, sessionId);
        } else {
          setTagStageStatus('skipped');
        }

        if (!controller.signal.aborted && sessionId === scanSessionIdRef.current) {
          setStep('review');
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (sessionId !== scanSessionIdRef.current) return;
        setProcessingError(
          err instanceof Error
            ? err.message
            : 'Background removal failed on this image. You can retry or keep the original photo.'
        );
      }
    },
    [allowVisionTagging, applyProcessedResult, requestedQuality, runServerVisionTagging]
  );

  const handleKeepOriginalFallback = async () => {
    if (!sourceBlob) return;
    const sessionId = scanSessionIdRef.current;
    setProcessingError(null);
    try {
      const fallback = await processOriginalGarmentFallback(sourceBlob);
      if (sessionId !== scanSessionIdRef.current) return;
      applyProcessedResult(fallback);
      setSegDone(true);
      setTagStageStatus('skipped');
      setTaggingNotice('Kept original photo without background removal.');
      setStep('review');
    } catch (err) {
      if (sessionId !== scanSessionIdRef.current) return;
      setProcessingError(err instanceof Error ? err.message : 'Unable to process image.');
    }
  };

  const handleCancelProcessing = () => {
    scanSessionIdRef.current += 1;
    abortRef.current?.abort();
    taggingAbortRef.current?.abort();
    setTaggingBusy(false);
    setSourceBlob(null);
    setSourcePreviewUrl(null);
    setProcessed(null);
    setProcessedPreviewUrl(null);
    setProcessingError(null);
    setStep('scan');
  };

  const handleCaptureFrame = async () => {
    if (cameraState === 'requesting') return;
    const video = videoRef.current;
    if (!video || cameraState !== 'active') {
      await startCamera(facingMode);
      return;
    }
    if (video.videoWidth === 0 || video.videoHeight === 0) {
      showStatusBanner('Camera preview is still initializing. Wait a moment or use Device Camera.');
      return;
    }

    const maxSide = getCaptureMaxDimension();
    const longest = Math.max(video.videoWidth, video.videoHeight);
    const scale = longest > maxSide ? maxSide / longest : 1;
    const targetW = Math.max(1, Math.round(video.videoWidth * scale));
    const targetH = Math.max(1, Math.round(video.videoHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    let blob: Blob | null = null;
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(video, 0, 0, targetW, targetH);

      blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9)
      );
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }

    stopCameraTracks();
    if (!blob) {
      showStatusBanner('Could not capture frame from camera.');
      return;
    }
    await beginProcessingPipeline(blob, 'Captured Garment');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      validateGarmentFile(file);
    } catch (err) {
      showStatusBanner(err instanceof Error ? err.message : 'Invalid image file.');
      return;
    }

    stopCameraTracks();
    const baseName = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' ').trim();
    await beginProcessingPipeline(file, baseName || undefined);
  };

  const handleSaveToWardrobe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);

    if (!processed) {
      setFormError('Please select or capture a garment photo first.');
      return;
    }
    if (!category) {
      setFormError('Please select whether this garment is a Top or Bottom.');
      return;
    }
    if (!name.trim()) {
      setFormError('Please enter a garment name before saving.');
      return;
    }

    setSaving(true);
    try {
      await saveGarment({
        name: name.trim(),
        category,
        imageBlob: processed.imageBlob,
        thumbBlob: processed.thumbBlob,
        width: processed.width,
        height: processed.height,
        cutoutStatus: processed.cutoutStatus,
        colorHex,
        colorName: colorName.trim() || 'Neutral',
        undertone,
        fabric,
        fit,
        pattern,
        vibe,
        notes,
        imageHash: processed.imageHash,
      });
      // Immediately release source photo, tagging preview, and object URLs from memory
      setSourceBlob(null);
      setSourcePreviewUrl(null);
      setProcessed(null);
      setProcessedPreviewUrl(null);
      showStatusBanner('Saved to Wardrobe.');
      router.push('/wardrobe');
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Could not save to local storage. Your draft is still here to retry.'
      );
    } finally {
      setSaving(false);
    }
  };

  const displayPreview = processedPreviewUrl ?? sourcePreviewUrl ?? '/assets/garments/white-shirt.png';

  return (
    <AppShell maxWidth="studio">
      <div className="flex flex-col gap-4">
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/wardrobe"
            onClick={cancelAllScannerWork}
            className="inline-flex items-center gap-1.5 min-h-[44px] -ml-1 text-sm text-[#A1A1AA] hover:text-[#FAFAFA]"
          >
            <ChevronLeft className="h-5 w-5" strokeWidth={1.5} />
            <span>
              {step === 'scan'
                ? 'Scan Garment'
                : step === 'processing'
                  ? 'Processing...'
                  : 'Confirm Details'}
            </span>
          </Link>

          {step === 'scan' && torchSupported && (
            <button
              type="button"
              onClick={() => void toggleTorch()}
              aria-pressed={torchOn}
              aria-label={torchOn ? 'Turn off flash' : 'Turn on flash'}
              className={`h-10 w-10 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                torchOn
                  ? 'border-[#E7E5E4] bg-[#FAFAFA] text-[#050505]'
                  : 'border-white/[0.12] bg-[#0E0E10] text-[#FAFAFA]'
              }`}
            >
              <Zap className="h-4 w-4" strokeWidth={1.5} />
            </button>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/*"
          onChange={(e) => void handleFileChange(e)}
          className="hidden"
          aria-label="Upload garment photo from gallery"
        />

        <input
          ref={nativeCameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => void handleFileChange(e)}
          className="hidden"
          aria-label="Capture garment photo with device camera"
        />

        {/* SCANNER VIEW */}
        {step === 'scan' && (
          <div className="flex flex-col gap-5">
            <div className="relative rounded-[24px] border border-white/[0.12] bg-[#0E0E10] min-h-[380px] sm:min-h-[430px] flex flex-col items-center justify-center p-6 overflow-hidden">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className={
                  cameraState === 'active'
                    ? 'absolute inset-0 w-full h-full object-cover'
                    : 'hidden'
                }
              />

              {/* Four crisp corner guides */}
              <div className="relative z-10 w-64 h-72 sm:w-72 sm:h-80 flex flex-col items-center justify-center p-5 text-center">
                <span className="absolute top-0 left-0 h-7 w-7 border-t-2 border-l-2 border-white/80 rounded-tl-lg" />
                <span className="absolute top-0 right-0 h-7 w-7 border-t-2 border-r-2 border-white/80 rounded-tr-lg" />
                <span className="absolute bottom-0 left-0 h-7 w-7 border-b-2 border-l-2 border-white/80 rounded-bl-lg" />
                <span className="absolute bottom-0 right-0 h-7 w-7 border-b-2 border-r-2 border-white/80 rounded-br-lg" />

                {cameraState !== 'active' && (
                  <div className="flex flex-col items-center gap-3">
                    <span className="h-12 w-12 rounded-2xl border border-white/[0.12] bg-white/[0.04] flex items-center justify-center">
                      <Camera className="h-5 w-5 text-[#A1A1AA]" strokeWidth={1.5} />
                    </span>

                    {cameraError ? (
                      <>
                        <p className="text-sm font-medium text-[#FAFAFA]">Camera unavailable</p>
                        <p className="text-xs text-[#A1A1AA] max-w-[26ch] leading-relaxed">
                          {cameraError}
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="text-sm font-medium text-[#FAFAFA]">
                          {cameraState === 'requesting'
                            ? 'Requesting camera...'
                            : 'Ready to scan'}
                        </p>
                        <p className="text-xs text-[#A1A1AA] max-w-[26ch] leading-relaxed">
                          Tap the shutter below to enable your camera, or pick a photo from your
                          gallery.
                        </p>
                      </>
                    )}

                    <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                      {cameraError && (
                        <button
                          type="button"
                          onClick={() => void startCamera(facingMode)}
                          className="min-h-[38px] px-3.5 rounded-full bg-[#FAFAFA] text-[#050505] text-xs font-medium cursor-pointer"
                        >
                          Retry Camera
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => nativeCameraInputRef.current?.click()}
                        className="min-h-[38px] px-3.5 rounded-full border border-white/[0.16] bg-white/[0.06] hover:bg-white/[0.12] text-xs text-[#FAFAFA] cursor-pointer"
                      >
                        Use Device Camera
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[38px] px-3.5 rounded-full border border-white/[0.16] bg-white/[0.06] hover:bg-white/[0.12] text-xs text-[#FAFAFA] cursor-pointer"
                      >
                        Upload from Gallery
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Camera Controls */}
            <div className="flex items-center justify-around px-4">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-12 w-12 min-h-[44px] min-w-[44px] rounded-2xl border border-white/[0.14] bg-[#0E0E10] hover:bg-white/[0.08] flex items-center justify-center text-[#FAFAFA] transition-colors cursor-pointer"
                aria-label="Upload from gallery"
                title="Upload from gallery"
              >
                <ImageIcon className="h-5 w-5" strokeWidth={1.5} />
              </button>

              <button
                type="button"
                onClick={() => void handleCaptureFrame()}
                className="h-16 w-16 rounded-full bg-[#FAFAFA] hover:bg-[#E7E5E4] ring-4 ring-white/25 transition-transform active:scale-95 flex items-center justify-center cursor-pointer"
                aria-label={cameraState === 'active' ? 'Capture garment photo' : 'Enable camera'}
              >
                <span className="h-14 w-14 rounded-full border-2 border-[#050505]" />
              </button>

              <button
                type="button"
                disabled={
                  cameraState === 'requesting' ||
                  (!hasMultipleCameras && cameraState !== 'active')
                }
                onClick={() => {
                  const next = facingMode === 'environment' ? 'user' : 'environment';
                  setFacingMode(next);
                  if (cameraState === 'active') {
                    void startCamera(next);
                  }
                }}
                className="h-12 w-12 min-h-[44px] min-w-[44px] rounded-2xl border border-white/[0.14] bg-[#0E0E10] hover:bg-white/[0.08] disabled:opacity-35 flex items-center justify-center text-[#A1A1AA] hover:text-[#FAFAFA] transition-colors cursor-pointer disabled:cursor-not-allowed"
                aria-label="Switch camera"
                title="Switch camera"
              >
                <RefreshCw className="h-5 w-5" strokeWidth={1.5} />
              </button>
            </div>

            {/* Photo / Upload Mode Switch */}
            <div className="flex justify-center">
              <div className="inline-flex rounded-full border border-white/[0.12] bg-[#0E0E10] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setScanTab('photo');
                    void startCamera(facingMode);
                  }}
                  className={`min-h-[36px] px-4 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    scanTab === 'photo' ? 'bg-[#FAFAFA] text-[#050505]' : 'text-[#A1A1AA]'
                  }`}
                >
                  Photo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScanTab('upload');
                    fileInputRef.current?.click();
                  }}
                  className={`min-h-[36px] px-4 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    scanTab === 'upload' ? 'bg-[#FAFAFA] text-[#050505]' : 'text-[#A1A1AA]'
                  }`}
                >
                  Upload
                </button>
              </div>
            </div>
          </div>
        )}

        {/* PROCESSING STAGES */}
        {step === 'processing' && (
          <div className="flex flex-col gap-6 py-2">
            <div
              className="rounded-[22px] border border-white/[0.12] p-8 flex items-center justify-center min-h-[290px]"
              style={{
                backgroundColor: '#0E0E10',
                backgroundImage:
                  'linear-gradient(45deg, rgba(255,255,255,0.03) 25%, transparent 25%), linear-gradient(-45deg, rgba(255,255,255,0.03) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.03) 75%), linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.03) 75%)',
                backgroundSize: '24px 24px',
                backgroundPosition: '0 0, 0 12px, 12px -12px, -12px 0px',
              }}
            >
              <img
                src={displayPreview}
                alt="Garment cutout preview"
                className="h-56 w-auto object-contain"
              />
            </div>

            <div className="rounded-[20px] border border-white/[0.12] bg-[#0E0E10] p-5 space-y-4">
              <div className="flex items-center gap-3 text-sm text-[#FAFAFA]">
                {segDone ? (
                  <span className="h-6 w-6 rounded-full sage-confirm flex items-center justify-center shrink-0">
                    <Check className="h-3.5 w-3.5" strokeWidth={2} />
                  </span>
                ) : (
                  <Loader2 className="h-6 w-6 text-[#FAFAFA] animate-spin shrink-0" strokeWidth={1.5} />
                )}
                <span>{segDone ? 'Removing background' : segProgressLabel}</span>
              </div>

              <div className="flex items-center gap-3 text-sm text-[#FAFAFA]">
                {tagStageStatus === 'done' ? (
                  <span className="h-6 w-6 rounded-full sage-confirm flex items-center justify-center shrink-0">
                    <Check className="h-3.5 w-3.5" strokeWidth={2} />
                  </span>
                ) : tagStageStatus === 'running' ? (
                  <Loader2 className="h-6 w-6 text-[#FAFAFA] animate-spin shrink-0" strokeWidth={1.5} />
                ) : (
                  <Circle className="h-6 w-6 text-[#52525B] shrink-0" strokeWidth={1.5} />
                )}
                <span className={tagStageStatus === 'pending' ? 'text-[#A1A1AA]' : ''}>
                  Checking garment details
                </span>
              </div>

              <div className="flex items-center gap-3 text-sm text-[#A1A1AA]">
                <Circle className="h-6 w-6 text-[#52525B] shrink-0" strokeWidth={1.5} />
                <span>Ready to review</span>
              </div>

              <p className="text-[11px] text-[#A1A1AA] leading-relaxed pt-1 border-t border-white/[0.08]">
                Background removal runs locally in your browser. First-time model download may
                require an internet connection.
              </p>

              {processingError ? (
                <div className="rounded-xl border border-white/[0.16] bg-white/[0.04] p-4 space-y-3">
                  <div className="flex items-start gap-2 text-xs text-[#FAFAFA]">
                    <AlertCircle className="h-4 w-4 text-[#A1A1AA] shrink-0 mt-0.5" strokeWidth={1.5} />
                    <span>{processingError}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => sourceBlob && void beginProcessingPipeline(sourceBlob)}
                      className="min-h-[40px] px-4 rounded-full bg-[#FAFAFA] text-[#050505] text-xs font-medium cursor-pointer"
                    >
                      Retry Removal
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleKeepOriginalFallback()}
                      className="min-h-[40px] px-4 rounded-full border border-white/[0.16] text-xs text-[#E7E5E4] cursor-pointer"
                    >
                      Keep Original Photo
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleCancelProcessing}
                  className="w-full min-h-[44px] rounded-full border border-white/[0.14] text-sm text-[#E7E5E4] hover:bg-white/[0.06] cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
        )}

        {/* REVIEW & SAVE FORM */}
        {step === 'review' && (
          <form onSubmit={(e) => void handleSaveToWardrobe(e)} className="flex flex-col gap-5">
            <div className="relative rounded-[22px] border border-white/[0.12] bg-[#0E0E10] p-6 flex flex-col items-center justify-center min-h-[210px]">
              <img
                src={displayPreview}
                alt="Garment cutout preview"
                className="h-44 w-auto object-contain"
              />
              {processed?.cutoutStatus === 'original' && (
                <span className="mt-2 font-utility text-[10px] px-2.5 py-1 rounded-full border border-white/[0.14] text-[#A1A1AA]">
                  Original Photo (Opaque)
                </span>
              )}
              {(processed?.qualityReport?.qualityWarning ||
                processed?.qualityModeUsed === 'fast') &&
                sourceBlob && (
                  <div className="mt-3 flex flex-col items-center gap-2 text-center">
                    {processed?.qualityReport?.qualityWarning && (
                      <p className="text-[11px] text-[#A1A1AA] max-w-xs">
                        {processed.qualityReport.qualityWarning}
                      </p>
                    )}
                    {processed?.qualityModeUsed === 'fast' && (
                      <button
                        type="button"
                        onClick={() => void beginProcessingPipeline(sourceBlob, name, 'high')}
                        className="min-h-[34px] px-3 rounded-full border border-white/[0.16] bg-white/[0.05] hover:bg-white/[0.1] text-[11px] text-[#FAFAFA] cursor-pointer"
                      >
                        Retry Higher Quality
                      </button>
                    )}
                  </div>
                )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="absolute bottom-3 right-3 h-9 w-9 rounded-full border border-white/[0.14] bg-[#050505]/80 hover:bg-white/[0.12] flex items-center justify-center text-[#FAFAFA] cursor-pointer"
                aria-label="Choose different photo"
                title="Change photo"
              >
                <Pencil className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>

            {/* Optional Auto-Tagging Consent Action */}
            {processed && (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.1] bg-[#0E0E10] px-4 py-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#FAFAFA]">Automatic garment details</div>
                  <div className="text-[11px] text-[#A1A1AA]">
                    {taggingNotice ?? 'Optional: fill attributes using server vision or edit below.'}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {taggingBusy && (
                    <button
                      type="button"
                      onClick={() => {
                        scanSessionIdRef.current += 1;
                        taggingAbortRef.current?.abort();
                        setTaggingBusy(false);
                        setTagStageStatus('skipped');
                      }}
                      className="min-h-[36px] px-3 rounded-full border border-white/[0.14] text-xs text-[#A1A1AA] hover:text-[#FAFAFA] cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={taggingBusy}
                    onClick={() => {
                      if (allowVisionTagging && !showPasscodeInput) {
                        void runServerVisionTagging(
                          processed.taggingBlob,
                          scanSessionIdRef.current
                        );
                      } else {
                        setConsentPromptOpen(true);
                      }
                    }}
                    className="min-h-[36px] px-3.5 rounded-full border border-white/[0.14] bg-white/[0.05] hover:bg-white/[0.1] text-xs text-[#FAFAFA] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {taggingBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
                    ) : (
                      <Tag className="h-3.5 w-3.5" strokeWidth={1.5} />
                    )}
                    {taggingBusy ? 'Checking...' : 'Auto-fill'}
                  </button>
                </div>
              </div>
            )}

            <div className="rounded-[20px] border border-white/[0.12] bg-[#0E0E10] divide-y divide-white/[0.1]">
              <label className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Name *</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={80}
                  placeholder="e.g. Blush Pink Oxford"
                  className="flex-1 bg-transparent text-right text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:outline-none"
                />
              </label>

              <div className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Category *</span>
                <div className="flex items-center gap-2">
                  {(['top', 'bottom'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`min-h-[34px] px-3.5 rounded-full text-xs capitalize transition-colors cursor-pointer ${
                        category === cat
                          ? 'bg-[#FAFAFA] text-[#050505] font-medium'
                          : 'border border-white/[0.12] text-[#A1A1AA] hover:text-[#FAFAFA]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Color</span>
                <div className="flex items-center gap-2.5 flex-1 justify-end">
                  <input
                    type="color"
                    value={colorHex}
                    onChange={(e) => setColorHex(e.target.value)}
                    aria-label="Color hex"
                    className="h-6 w-6 rounded-full bg-transparent border border-white/20 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={colorName}
                    onChange={(e) => setColorName(e.target.value)}
                    maxLength={40}
                    aria-label="Color name"
                    className="w-32 bg-transparent text-right text-sm text-[#FAFAFA] focus:outline-none"
                  />
                </div>
              </div>

              <label className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Undertone</span>
                <select
                  value={undertone}
                  onChange={(e) => setUndertone(e.target.value as Undertone)}
                  className="bg-[#0E0E10] text-right text-sm text-[#FAFAFA] capitalize focus:outline-none cursor-pointer"
                >
                  {UNDERTONE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Fabric</span>
                <select
                  value={fabric}
                  onChange={(e) => setFabric(e.target.value as FabricType)}
                  className="bg-[#0E0E10] text-right text-sm text-[#FAFAFA] capitalize focus:outline-none cursor-pointer"
                >
                  {FABRIC_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Fit</span>
                <select
                  value={fit}
                  onChange={(e) => setFit(e.target.value as FitType)}
                  className="bg-[#0E0E10] text-right text-sm text-[#FAFAFA] capitalize focus:outline-none cursor-pointer"
                >
                  {FIT_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Pattern</span>
                <select
                  value={pattern}
                  onChange={(e) => setPattern(e.target.value as PatternType)}
                  className="bg-[#0E0E10] text-right text-sm text-[#FAFAFA] capitalize focus:outline-none cursor-pointer"
                >
                  {PATTERN_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Vibe</span>
                <select
                  value={vibe}
                  onChange={(e) => setVibe(e.target.value as StyleVibe)}
                  className="bg-[#0E0E10] text-right text-sm text-[#FAFAFA] capitalize focus:outline-none cursor-pointer"
                >
                  {VIBE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="px-4 py-3 flex items-center justify-between gap-4">
                <span className="text-xs text-[#A1A1AA] w-24 shrink-0">Notes</span>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={160}
                  placeholder="Optional"
                  className="flex-1 bg-transparent text-right text-sm text-[#FAFAFA] placeholder:text-[#52525B] focus:outline-none"
                />
              </label>
            </div>

            {formError && (
              <div
                role="alert"
                className="rounded-2xl border border-white/[0.16] bg-white/[0.05] px-4 py-3 text-xs text-[#FAFAFA]"
              >
                {formError}
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="w-full h-13 min-h-[48px] rounded-full bg-[#FAFAFA] hover:bg-[#E7E5E4] disabled:opacity-50 text-[#050505] font-medium text-[15px] transition-colors cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save to Wardrobe'}
            </button>
          </form>
        )}
      </div>

      {/* Explicit Vision Tagging Consent Modal */}
      {consentPromptOpen && processed && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Automatic garment details consent"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setConsentPromptOpen(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-[24px] sm:rounded-[24px] bg-[#0E0E10] border border-white/[0.14] p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-base font-medium text-[#FAFAFA]">Automatic garment details</h2>
            <p className="text-xs text-[#A1A1AA] leading-relaxed">
              A small image of this garment can be sent for automatic details. You can enter details
              yourself instead.
            </p>
            {showPasscodeInput && (
              <label className="block space-y-1.5">
                <span className="text-[11px] text-[#A1A1AA]">Owner passcode</span>
                <input
                  type="password"
                  value={ownerTokenInput}
                  onChange={(e) => setOwnerTokenInput(e.target.value)}
                  placeholder="Enter server owner passcode"
                  className="w-full h-10 px-3 rounded-xl border border-white/[0.14] bg-[#050505] text-sm text-[#FAFAFA] focus:outline-none"
                />
              </label>
            )}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setConsentPromptOpen(false)}
                className="flex-1 min-h-[44px] rounded-full border border-white/[0.14] text-sm text-[#E7E5E4] cursor-pointer"
              >
                Enter Manually
              </button>
              <button
                type="button"
                onClick={() => {
                  setConsentPromptOpen(false);
                  void setAllowVisionTagging(true);
                  void runServerVisionTagging(
                    processed.taggingBlob,
                    scanSessionIdRef.current,
                    ownerTokenInput
                  );
                }}
                className="flex-1 min-h-[44px] rounded-full bg-[#FAFAFA] text-[#050505] text-sm font-medium cursor-pointer"
              >
                Allow &amp; Check
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
