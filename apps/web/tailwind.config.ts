import type { Config } from 'tailwindcss';

// Every colour comes from the CSS variables in src/styles/tokens.css: no hex values in components.
const v = (name: string) => `var(--${name})`;

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: v('bg'),
        sidebar: v('sidebar'),
        panel: v('panel'),
        'panel-2': v('panel-2'),
        hairline: v('hairline'),
        text: v('text'),
        'text-2': v('text-2'),
        muted: v('muted'),
        accent: v('accent'),
        'accent-hover': v('accent-hover'),
        success: v('success'),
        warning: v('warning'),
        danger: v('danger'),
        frame: v('frame'),
        paper: v('paper'),
        ink: v('ink'),
        'frame-text': v('frame-text'),
        'frame-line': v('frame-line'),
        'hl-yellow': v('hl-yellow'),
      },
      fontFamily: {
        ui: ['Inter', 'system-ui', 'sans-serif'],
        serif: ['Lora', 'Georgia', 'serif'],
        hand: ['"Patrick Hand"', 'cursive'],
      },
      borderRadius: { frame: '12px', paper: '3px' },
      transitionDuration: { DEFAULT: '180ms' },
    },
  },
  plugins: [],
} satisfies Config;
