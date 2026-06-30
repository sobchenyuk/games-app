import {
  createIcons,
  Gamepad2,
  User,
  Blocks,
  Spline,
  Hash,
  Home,
  Package,
  Circle,
  Heart,
  Key,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  ChevronsDown,
  RotateCw,
  RotateCcw,
} from 'lucide';

const USED_ICONS = {
  Gamepad2,
  User,
  Blocks,
  Spline,
  Hash,
  Home,
  Package,
  Circle,
  Heart,
  Key,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  ChevronsDown,
  RotateCw,
  RotateCcw,
};

export function refreshIcons() {
  createIcons({ icons: USED_ICONS });
}
