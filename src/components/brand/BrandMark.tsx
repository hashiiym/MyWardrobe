import React from 'react';

interface BrandMarkProps {
  variant?: 'white' | 'black';
  showWordmark?: boolean;
  /** 'header' renders the SVG angular M + crisp HTML text; 'lockup' renders the supplied PNG wordmark lockup */
  lockupStyle?: 'header' | 'lockup';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const MARK_SIZES = {
  sm: 'h-5 w-6',
  md: 'h-6 w-7',
  lg: 'h-9 w-11',
} as const;

const LOCKUP_SIZES = {
  sm: 'h-4 w-auto',
  md: 'h-5 w-auto',
  lg: 'h-7 w-auto',
} as const;

const TEXT_SIZES = {
  sm: 'text-[15px]',
  md: 'text-lg',
  lg: 'text-2xl',
} as const;

export function BrandMark({
  variant = 'white',
  showWordmark = true,
  lockupStyle = 'header',
  size = 'md',
  className = '',
}: BrandMarkProps) {
  const markSrc =
    variant === 'white' ? '/assets/brand/logo-mark-white.svg' : '/assets/brand/logo-mark-black.svg';
  const wordmarkSrc =
    variant === 'white' ? '/assets/brand/wordmark-white.png' : '/assets/brand/wordmark-black.png';

  if (showWordmark && lockupStyle === 'lockup') {
    return (
      <span className={`inline-flex items-center select-none ${className}`}>
        <img
          src={wordmarkSrc}
          alt="My Wardrobe"
          width={1274}
          height={212}
          className={`${LOCKUP_SIZES[size]} object-contain shrink-0`}
        />
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center gap-2 select-none ${className}`}>
      <img
        src={markSrc}
        alt={showWordmark ? '' : 'My Wardrobe'}
        aria-hidden={showWordmark ? true : undefined}
        width={120}
        height={100}
        className={`${MARK_SIZES[size]} object-contain shrink-0`}
      />
      {showWordmark && (
        <span
          className={`font-editorial font-semibold tracking-tight ${TEXT_SIZES[size]} ${
            variant === 'white' ? 'text-[#FAFAFA]' : 'text-[#050505]'
          }`}
        >
          My Wardrobe
        </span>
      )}
    </span>
  );
}
