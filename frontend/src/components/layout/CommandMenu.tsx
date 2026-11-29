import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command';
import { NAV_GROUPS } from '@/config/navigation';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { Moon, Sun, Palette, LogOut } from 'lucide-react';

interface CommandMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CommandMenu({ open, onOpenChange }: CommandMenuProps) {
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();
  const { user, logout } = useAuth();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  const go = (to: string) => {
    onOpenChange(false);
    navigate(to);
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Command Menu"
      description="Navigate to any workspace view or run an action."
    >
      <CommandInput placeholder="Type a page or command…" />
      <CommandList>
        <CommandEmpty>No matching pages or actions.</CommandEmpty>

        {NAV_GROUPS.map((group) => (
          <CommandGroup key={group.label} heading={group.label}>
            {group.items.map((item) => {
              const Icon = item.icon;
              return (
                <CommandItem
                  key={item.to}
                  value={`${item.label} ${(item.keywords || []).join(' ')}`}
                  onSelect={() => go(item.to)}
                >
                  <Icon className="size-4 text-muted-foreground" />
                  <span>{item.label}</span>
                </CommandItem>
              );
            })}
          </CommandGroup>
        ))}

        <CommandSeparator />

        <CommandGroup heading="Preferences & Tools">
          <CommandItem
            value="toggle theme light dark appearance"
            onSelect={() => {
              toggleTheme();
              onOpenChange(false);
            }}
          >
            {theme === 'dark' ? (
              <Sun className="size-4 text-muted-foreground" />
            ) : (
              <Moon className="size-4 text-muted-foreground" />
            )}
            <span>Switch to {theme === 'dark' ? 'Light' : 'Dark'} Theme</span>
          </CommandItem>
          <CommandItem value="style guide design system tokens" onSelect={() => go('/style-guide')}>
            <Palette className="size-4 text-muted-foreground" />
            <span>Design System &amp; Style Guide</span>
            <CommandShortcut>Dev</CommandShortcut>
          </CommandItem>
          {user && (
            <CommandItem
              value="sign out logout"
              onSelect={async () => {
                onOpenChange(false);
                await logout();
                navigate('/');
              }}
            >
              <LogOut className="size-4 text-muted-foreground" />
              <span>Sign Out</span>
            </CommandItem>
          )}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
