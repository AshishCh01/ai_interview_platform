import * as React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Menu,
  PanelLeft,
  Search,
  Sun,
  Moon,
  LogOut,
  Palette,
  LayoutDashboard,
  ChevronDown,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { CommandMenu } from '@/components/layout/CommandMenu';
import { NAV_GROUPS, getRouteLabel } from '@/config/navigation';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

interface AppShellProps {
  children: React.ReactNode;
  pageTitle?: string;
}

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const { pathname } = useLocation();

  const isActive = (to: string) => pathname === to || pathname.startsWith(`${to}/`);

  return (
    <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
      {NAV_GROUPS.map((group) => (
        <div key={group.label} className="space-y-1">
          <p className="px-2.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground/80">
            {group.label}
          </p>
          <div className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={onNavigate}
                  className={cn(
                    'flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] transition-colors',
                    active
                      ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium'
                      : 'text-muted-foreground hover:text-foreground hover:bg-sidebar-accent/60',
                  )}
                >
                  <Icon
                    className={cn(
                      'size-4 shrink-0',
                      active ? 'text-primary' : 'text-muted-foreground',
                    )}
                  />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

const SIDEBAR_STORAGE_KEY = 'probeai-sidebar-open';

export function AppShell({ children, pageTitle }: AppShellProps) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [commandOpen, setCommandOpen] = React.useState(false);
  const [desktopOpen, setDesktopOpen] = React.useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) !== 'false';
    } catch {
      return true;
    }
  });

  const toggleDesktopSidebar = React.useCallback(() => {
    setDesktopOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        toggleDesktopSidebar();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleDesktopSidebar]);

  const currentLabel = pageTitle || getRouteLabel(pathname);
  const displayName = user?.name || user?.email || 'Guest Preview';
  const displayEmail = user?.email || 'Not signed in';
  const initials = (user?.name || user?.email || 'P').slice(0, 2).toUpperCase();

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const sidebarToggleButton = (className?: string) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={toggleDesktopSidebar}
          aria-label={desktopOpen ? 'Hide sidebar' : 'Show sidebar'}
          aria-expanded={desktopOpen}
          className={className}
        >
          <PanelLeft className="size-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent className="flex items-center gap-2">
        <span>Toggle sidebar</span>
        <kbd className="rounded bg-background/20 px-1.5 py-0.5 text-[10px] font-mono">
          Ctrl+Shift+S
        </kbd>
      </TooltipContent>
    </Tooltip>
  );

  return (
    <div className="min-h-screen bg-background text-foreground flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-1.5 focus:text-xs focus:font-medium focus:text-primary-foreground focus:outline-none focus:ring-2 focus:ring-ring"
      >
        Skip to main content
      </a>
      {/* Desktop Sidebar (collapsible) */}
      <aside
        aria-hidden={!desktopOpen}
        className={cn(
          'hidden md:flex md:flex-col md:fixed md:inset-y-0 bg-sidebar z-20 overflow-hidden transition-[width] duration-200 ease-out',
          desktopOpen
            ? 'md:w-60 border-r border-sidebar-border'
            : 'md:w-0 border-r-0 pointer-events-none invisible',
        )}
      >
        <div className="w-60 h-full flex flex-col">
          <div className="h-14 px-4 flex items-center justify-between border-b border-sidebar-border shrink-0">
            <Link to={user ? '/dashboard' : '/'} className="focus-visible:outline-none">
              <BrandLogo size="sm" showWordmark />
            </Link>
            {sidebarToggleButton()}
          </div>

          <SidebarNav />

          <div className="p-3 border-t border-sidebar-border space-y-1">
            <Link
              to="/style-guide"
              className={cn(
                'flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-xs transition-colors',
                pathname === '/style-guide'
                  ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium'
                  : 'text-muted-foreground hover:text-foreground hover:bg-sidebar-accent/60',
              )}
            >
              <Palette className="size-3.5 shrink-0" />
              <span>Style Guide</span>
            </Link>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-64 p-0 bg-sidebar border-sidebar-border">
          <SheetHeader className="h-14 px-4 flex-row items-center border-b border-sidebar-border space-y-0">
            <SheetTitle className="flex items-center">
              <BrandLogo size="sm" showWordmark />
            </SheetTitle>
          </SheetHeader>
          <div className="flex flex-col h-[calc(100%-3.5rem)]">
            <SidebarNav onNavigate={() => setMobileOpen(false)} />
            <div className="p-3 border-t border-sidebar-border">
              <Link
                to="/style-guide"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-sidebar-accent/60"
              >
                <Palette className="size-3.5" />
                <span>Style Guide</span>
              </Link>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* Main Content Area */}
      <div
        className={cn(
          'flex-1 flex flex-col min-w-0 transition-[padding] duration-200 ease-out',
          desktopOpen ? 'md:pl-60' : 'md:pl-0',
        )}
      >
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-14 border-b border-border bg-background/95 backdrop-blur-sm px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Button
              variant="ghost"
              size="icon-sm"
              className="md:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="size-4" />
            </Button>
            {!desktopOpen && (
              <div className="hidden md:flex items-center gap-2 mr-1">
                {sidebarToggleButton()}
                <Link to={user ? '/dashboard' : '/'} className="focus-visible:outline-none">
                  <BrandLogo size="sm" />
                </Link>
                <Separator orientation="vertical" className="h-4 mx-0.5" />
              </div>
            )}
            <span className="text-sm font-medium text-foreground truncate">{currentLabel}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCommandOpen(true)}
              className="h-8 gap-2 text-muted-foreground font-normal px-2.5 sm:w-52 justify-between"
            >
              <span className="inline-flex items-center gap-1.5">
                <Search className="size-3.5" />
                <span className="hidden sm:inline text-xs">Jump to…</span>
              </span>
              <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">
                Ctrl K
              </kbd>
            </Button>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={toggleTheme}
                  aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
                >
                  {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                Switch to {theme === 'dark' ? 'light' : 'dark'} mode
              </TooltipContent>
            </Tooltip>

            <Separator orientation="vertical" className="h-5 mx-0.5" />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 gap-2 px-1.5"
                  aria-label="User menu"
                >
                  <Avatar className="size-6">
                    <AvatarFallback className="text-[11px] font-medium bg-primary/15 text-primary">
                      {initials}
                    </AvatarFallback>
                  </Avatar>
                  <span className="hidden sm:inline text-xs font-medium max-w-28 truncate">
                    {displayName}
                  </span>
                  <ChevronDown className="size-3.5 text-muted-foreground hidden sm:inline" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="font-normal">
                  <div className="flex flex-col space-y-0.5">
                    <p className="text-sm font-medium leading-none truncate">{displayName}</p>
                    <p className="text-xs text-muted-foreground truncate">{displayEmail}</p>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {user ? (
                  <>
                    <DropdownMenuItem onClick={() => navigate('/dashboard')}>
                      <LayoutDashboard className="size-4" />
                      Dashboard
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => navigate('/style-guide')}>
                      <Palette className="size-4" />
                      Style Guide
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={handleLogout}
                      className="text-destructive focus:text-destructive"
                    >
                      <LogOut className="size-4" />
                      Sign out
                    </DropdownMenuItem>
                  </>
                ) : (
                  <>
                    <DropdownMenuItem onClick={() => navigate('/login')}>
                      Sign in
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => navigate('/register')}>
                      Create account
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Page Body */}
        <main
          id="main-content"
          tabIndex={-1}
          className={cn(
            'flex-1 px-4 sm:px-6 lg:px-8 py-6 w-full mx-auto focus:outline-none transition-[max-width] duration-200',
            desktopOpen ? 'max-w-6xl' : 'max-w-7xl',
          )}
        >
          {children}
        </main>
      </div>

      <CommandMenu open={commandOpen} onOpenChange={setCommandOpen} />
    </div>
  );
}
