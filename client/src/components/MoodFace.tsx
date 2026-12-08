import React from 'react';
import type { MoodLevel } from '../types';

export interface MoodMeta {
  level: MoodLevel;
  label: string;
  color: string;
  bgTint: string;
  faceStroke: string;
}

export const MOOD_META: Record<MoodLevel, MoodMeta> = {
  1: {
    level: 1,
    label: 'awful',
    color: '#F28B82',
    bgTint: 'rgba(242, 139, 130, 0.18)',
    faceStroke: '#3B0D0C',
  },
  2: {
    level: 2,
    label: 'bad',
    color: '#FB923C',
    bgTint: 'rgba(251, 146, 60, 0.18)',
    faceStroke: '#431407',
  },
  3: {
    level: 3,
    label: 'meh',
    color: '#A8C7FA',
    bgTint: 'rgba(168, 199, 250, 0.18)',
    faceStroke: '#062E6F',
  },
  4: {
    level: 4,
    label: 'good',
    color: '#81C995',
    bgTint: 'rgba(129, 201, 149, 0.18)',
    faceStroke: '#052E16',
  },
  5: {
    level: 5,
    label: 'amazing',
    color: '#34D399',
    bgTint: 'rgba(52, 211, 153, 0.2)',
    faceStroke: '#022C22',
  },
};

export const MOOD_LEVELS: MoodLevel[] = [1, 2, 3, 4, 5];

interface MoodFaceProps {
  mood: MoodLevel;
  size?: number;
  selected?: boolean;
  muted?: boolean;
  className?: string;
}

export const MoodFace: React.FC<MoodFaceProps> = ({
  mood,
  size = 44,
  selected = false,
  muted = false,
  className = '',
}) => {
  const meta = MOOD_META[mood];
  const stroke = muted ? '#9AA0A6' : meta.faceStroke;
  const fill = muted ? '#282A2C' : meta.color;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      className={`transition-transform duration-150 ${selected ? 'scale-105' : ''} ${className}`}
      aria-label={meta.label}
    >
      <circle cx="24" cy="24" r="22" fill={fill} />
      {/* Eyes */}
      {mood === 1 && (
        <>
          <path d="M14 19L19 22M19 19L14 22" stroke={stroke} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M29 19L34 22M34 19L29 22" stroke={stroke} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M16 34C18.5 29.5 29.5 29.5 32 34" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" />
        </>
      )}
      {mood === 2 && (
        <>
          <circle cx="17" cy="20" r="2.3" fill={stroke} />
          <circle cx="31" cy="20" r="2.3" fill={stroke} />
          <path d="M17 32.5C19.5 29.5 28.5 29.5 31 32.5" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" />
        </>
      )}
      {mood === 3 && (
        <>
          <circle cx="17" cy="20" r="2.3" fill={stroke} />
          <circle cx="31" cy="20" r="2.3" fill={stroke} />
          <line x1="17" y1="31" x2="31" y2="31" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" />
        </>
      )}
      {mood === 4 && (
        <>
          <circle cx="17" cy="20" r="2.3" fill={stroke} />
          <circle cx="31" cy="20" r="2.3" fill={stroke} />
          <path d="M16.5 29C19 33.5 29 33.5 31.5 29" stroke={stroke} strokeWidth="2.6" strokeLinecap="round" />
        </>
      )}
      {mood === 5 && (
        <>
          <path d="M14.5 20.5C15.5 18 18.5 18 19.5 20.5" stroke={stroke} strokeWidth="2.5" strokeLinecap="round" />
          <path d="M28.5 20.5C29.5 18 32.5 18 33.5 20.5" stroke={stroke} strokeWidth="2.5" strokeLinecap="round" />
          <path
            d="M15.5 28C17.5 35.5 30.5 35.5 32.5 28Z"
            fill={stroke}
            stroke={stroke}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </>
      )}
    </svg>
  );
};
