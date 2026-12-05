export const COLORS = {
  canvas: '#090C11',
  surface: '#121721',
  surfaceElevated: '#171E2B',
  inputWell: '#1C2331',
  border: '#242D3D',
  accent: '#14F195',
  accentDim: 'rgba(20, 241, 149, 0.14)',
  positive: '#14F195',
  negative: '#FF5A6E',
  warning: '#F5B841',
  textPrimary: '#F3F6FA',
  textSecondary: '#98A4B8',
  textMuted: '#647084',
  negativeDim: 'rgba(255, 90, 110, 0.14)',
  warningDim: 'rgba(245, 184, 65, 0.14)',
} as const;

export const SPACING = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const RADII = { sm: 6, md: 10, lg: 16, pill: 999 } as const;
export const TYPOGRAPHY = { caption: 11, label: 13, body: 16, title: 22, display: 32 } as const;
export const tabularNums = { fontVariant: ['tabular-nums'] as const };
