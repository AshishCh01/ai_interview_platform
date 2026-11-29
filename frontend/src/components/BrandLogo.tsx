import { BRAND } from '@/config/brand';
import { cn } from '@/lib/utils';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  showTagline?: boolean;
  className?: string;
}

const SIZE_MAP = {
  sm: 'size-6',
  md: 'size-7',
  lg: 'size-9',
};

export function BrandLogo({
  size = 'md',
  showWordmark = true,
  showTagline = false,
  className,
}: BrandLogoProps) {
  return (
    <span className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <img
        src={BRAND.logo.lightSm}
        alt=""
        aria-hidden="true"
        width={36}
        height={36}
        className={cn(SIZE_MAP[size], 'shrink-0 object-contain dark:hidden')}
      />
      <img
        src={BRAND.logo.darkSm}
        alt=""
        aria-hidden="true"
        width={36}
        height={36}
        className={cn(SIZE_MAP[size], 'hidden shrink-0 object-contain dark:block')}
      />
      {showWordmark && (
        <span className="flex flex-col leading-none">
          <span className="font-semibold tracking-tight text-foreground text-[15px]">
            {BRAND.name}
          </span>
          {showTagline && (
            <span className="text-[11px] text-muted-foreground mt-0.5 font-normal">
              {BRAND.tagline}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
