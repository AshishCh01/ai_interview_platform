import {
  LayoutDashboard,
  Mic,
  Building2,
  Code2,
  FileText,
  Brain,
  Activity,
  Map,
  Target,
  BookOpen,
  BookMarked,
  History,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  keywords?: string[];
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, keywords: ['home', 'analytics', 'overview'] },
    ],
  },
  {
    label: 'Interviews',
    items: [
      { to: '/ai-interview', label: 'AI Interview', icon: Mic, keywords: ['mock', 'voice', 'hr', 'technical'] },
      { to: '/company-prep', label: 'Company Prep', icon: Building2, keywords: ['google', 'amazon', 'faang'] },
      { to: '/practice-interview', label: 'Practice Bank', icon: BookOpen, keywords: ['questions', 'timed', 'dsa'] },
      { to: '/interview-history', label: 'History', icon: History, keywords: ['past', 'sessions', 'reports'] },
    ],
  },
  {
    label: 'Career & Practice',
    items: [
      { to: '/coding', label: 'Coding Prep', icon: Code2, keywords: ['dsa', 'leetcode', 'problems'] },
      { to: '/resume', label: 'Resume', icon: FileText, keywords: ['ats', 'pdf', 'optimize'] },
      { to: '/story-vault', label: 'Story Vault', icon: BookMarked, keywords: ['star', 'behavioral', 'stories'] },
      { to: '/job-matching', label: 'Job Match', icon: Target, keywords: ['salary', 'fit', 'companies'] },
      { to: '/roadmap', label: 'Roadmap', icon: Map, keywords: ['study', 'plan', 'weeks'] },
    ],
  },
  {
    label: 'Delivery Tools',
    items: [
      { to: '/emotion', label: 'Emotion Lab', icon: Brain, keywords: ['camera', 'expression', 'face'] },
      { to: '/confidence', label: 'Speech Confidence', icon: Activity, keywords: ['wpm', 'filler', 'microphone'] },
    ],
  },
];

export const ALL_NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

export function getRouteLabel(pathname: string): string {
  if (pathname === '/style-guide') return 'Style Guide';
  if (pathname === '/practice-interview') return 'Practice Bank';
  if (pathname === '/interview-history') return 'Interview History';
  if (pathname.startsWith('/ai-interview/')) return 'AI Interview Room';
  if (pathname.startsWith('/resume/') && pathname.endsWith('/analysis')) return 'Resume Analysis';
  const match = ALL_NAV_ITEMS.find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`));
  return match?.label ?? 'Workspace';
}
