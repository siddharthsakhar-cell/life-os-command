import React from 'react';
import {
  Activity,
  Award,
  BookOpen,
  Briefcase,
  Calculator,
  Camera,
  Code2,
  Coffee,
  Dumbbell,
  Film,
  Flame,
  Gamepad2,
  GraduationCap,
  Heart,
  Laptop,
  Moon,
  Music,
  Palette,
  PenTool,
  Sparkles,
  Sunrise,
  Target,
  Tv,
  Zap,
} from 'lucide-react';

export const ACTIVITY_ICON_OPTIONS: Array<{ key: string; label: string }> = [
  { key: 'target', label: 'Archery' },
  { key: 'film', label: 'Video' },
  { key: 'sparkles', label: 'Motion' },
  { key: 'calculator', label: 'CA Study' },
  { key: 'graduation', label: 'B.Com' },
  { key: 'book', label: 'Reading' },
  { key: 'dumbbell', label: 'Workout' },
  { key: 'sunrise', label: 'Morning' },
  { key: 'moon', label: 'Night' },
  { key: 'code', label: 'Coding' },
  { key: 'laptop', label: 'Work' },
  { key: 'coffee', label: 'Break' },
  { key: 'music', label: 'Music' },
  { key: 'palette', label: 'Design' },
  { key: 'camera', label: 'Shoot' },
  { key: 'heart', label: 'Health' },
  { key: 'flame', label: 'Focus' },
  { key: 'zap', label: 'Energy' },
];

export function renderActivityIcon(iconKey: string, className = 'w-5 h-5'): React.ReactNode {
  const k = (iconKey || '').toLowerCase();
  if (k.includes('archery') || k.includes('target')) return <Target className={className} />;
  if (k.includes('video') || k.includes('film')) return <Film className={className} />;
  if (k.includes('motion') || k.includes('sparkle')) return <Sparkles className={className} />;
  if (k.includes('calc') || k === 'ca') return <Calculator className={className} />;
  if (k.includes('grad') || k.includes('bcom') || k.includes('b.com')) return <GraduationCap className={className} />;
  if (k.includes('book') || k.includes('read')) return <BookOpen className={className} />;
  if (k.includes('dumb') || k.includes('work') && !k.includes('laptop')) return <Dumbbell className={className} />;
  if (k.includes('sun') || k.includes('wake')) return <Sunrise className={className} />;
  if (k.includes('moon') || k.includes('9:30') || k.includes('sleep') || k.includes('night')) return <Moon className={className} />;
  if (k.includes('code')) return <Code2 className={className} />;
  if (k.includes('laptop') || k.includes('brief')) return <Laptop className={className} />;
  if (k.includes('coffee')) return <Coffee className={className} />;
  if (k.includes('music')) return <Music className={className} />;
  if (k.includes('palette') || k.includes('pen')) return <Palette className={className} />;
  if (k.includes('camera')) return <Camera className={className} />;
  if (k.includes('heart')) return <Heart className={className} />;
  if (k.includes('flame')) return <Flame className={className} />;
  if (k.includes('zap')) return <Zap className={className} />;
  if (k.includes('award')) return <Award className={className} />;
  if (k.includes('tv')) return <Tv className={className} />;
  if (k.includes('game')) return <Gamepad2 className={className} />;
  if (k.includes('pen')) return <PenTool className={className} />;
  if (k.includes('job')) return <Briefcase className={className} />;
  return <Activity className={className} />;
}

export const DEFAULT_ACTIVITY_ICON_BY_NAME: Record<string, string> = {
  'Archery Practice': 'target',
  'Video Editing': 'film',
  'Motion Graphics': 'sparkles',
  'CA Study': 'calculator',
  'B.Com Study': 'graduation',
  Reading: 'book',
  Workout: 'dumbbell',
  'Early Wake-Up': 'sunrise',
  '9:30 PM Routine': 'moon',
};
