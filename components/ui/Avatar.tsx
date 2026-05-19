import clsx from 'clsx';
import { hashColor, initials } from '@/lib/format';

const SIZES = {
  sm: 'h-6 w-6 text-xs',
  md: 'h-9 w-9 text-sm',
  lg: 'h-14 w-14 text-lg',
};

export function Avatar({
  firstName,
  lastName,
  size = 'md',
  className,
}: {
  firstName: string;
  lastName: string;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        'inline-flex items-center justify-center rounded-full text-white font-medium',
        hashColor(firstName + lastName),
        SIZES[size],
        className
      )}
    >
      {initials(firstName, lastName)}
    </div>
  );
}
