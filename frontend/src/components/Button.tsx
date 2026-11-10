import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'buy' | 'sell'
export type ButtonSize = 'sm' | 'md' | 'lg'

type BtnProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> & {
  variant?: ButtonVariant
  size?: ButtonSize
  className?: string
}

/** Pembungkus tipis kelas `.btn` (lihat DESIGN.md). */
export function Button({ variant = 'secondary', size = 'md', className, type = 'button', ...rest }: BtnProps) {
  return <button type={type} className={`btn btn--${variant} btn--${size}${className ? ` ${className}` : ''}`} {...rest} />
}

type IconBtnProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'aria-label' | 'children'> & {
  'aria-label': string
  icon: ReactNode
  ref?: Ref<HTMLButtonElement>
  size?: 'sm' | 'md'
  className?: string
}

/** Tombol ikon: `aria-label` wajib; `title` otomatis sama dengan label bila tidak diberikan. */
export function IconButton({ icon, size = 'md', className, type = 'button', title, ...rest }: IconBtnProps) {
  return (
    <button type={type} title={title ?? rest['aria-label']}
            className={`icon-btn${size === 'sm' ? ' icon-btn--sm' : ''}${className ? ` ${className}` : ''}`} {...rest}>
      {icon}
    </button>
  )
}
