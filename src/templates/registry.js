export const DEFAULT_TEMPLATE_ID = 'artisan-gold';

export const TEMPLATE_IDS = ['artisan-gold', 'editorial-bistro', 'fresh-market'];

export const TEMPLATES = [
  {
    id: 'artisan-gold',
    nameKey: 'appearance.templates.artisan_gold.name',
    taglineKey: 'appearance.templates.artisan_gold.tagline',
    descriptionKey: 'appearance.templates.artisan_gold.description',
    layoutStyle: 'classic-header',
    fonts: {
      heading: 'Work Sans',
      body: 'Work Sans',
    },
    radius: {
      card: '1rem',
      btn: '0.75rem',
    },
    swatches: {
      dark: {
        bg: '#1a1812',
        surface: '#2a261a',
        elevated: '#221d12',
        primary: '#d4af35',
        onPrimary: '#1a1812',
        secondary: '#00a878',
        text: '#f1f5f9',
        textMuted: '#9c917a',
        border: '#3a311e',
      },
      light: {
        bg: '#faf8f3',
        surface: '#ffffff',
        elevated: '#f3efe6',
        primary: '#c79a20',
        onPrimary: '#1a1812',
        secondary: '#047857',
        text: '#1c1917',
        textMuted: '#655e55',
        border: '#e2d9c5',
      },
    },
  },
  {
    id: 'editorial-bistro',
    nameKey: 'appearance.templates.editorial_bistro.name',
    taglineKey: 'appearance.templates.editorial_bistro.tagline',
    descriptionKey: 'appearance.templates.editorial_bistro.description',
    layoutStyle: 'editorial-masthead',
    fonts: {
      heading: 'Playfair Display',
      body: 'Inter',
    },
    radius: {
      card: '0.125rem',
      btn: '0.125rem',
    },
    swatches: {
      dark: {
        bg: '#121417',
        surface: '#1a1d22',
        elevated: '#22262c',
        primary: '#e06d53',
        onPrimary: '#121417',
        secondary: '#6ea07d',
        text: '#f3f1ec',
        textMuted: '#9397a0',
        border: '#2c3038',
      },
      light: {
        bg: '#fbf9f5',
        surface: '#ffffff',
        elevated: '#f2efe8',
        primary: '#c84b31',
        onPrimary: '#ffffff',
        secondary: '#4a6b53',
        text: '#141413',
        textMuted: '#6b6860',
        border: '#e3ded4',
      },
    },
  },
  {
    id: 'fresh-market',
    nameKey: 'appearance.templates.fresh_market.name',
    taglineKey: 'appearance.templates.fresh_market.tagline',
    descriptionKey: 'appearance.templates.fresh_market.description',
    layoutStyle: 'top-header-portal',
    fonts: {
      heading: 'Manrope',
      body: 'Manrope',
    },
    radius: {
      card: '1.5rem',
      btn: '9999px',
    },
    swatches: {
      dark: {
        bg: '#0d1512',
        surface: '#15221c',
        elevated: '#1c2e26',
        primary: '#34d399',
        onPrimary: '#0d1512',
        secondary: '#fbbf24',
        text: '#ecfdf5',
        textMuted: '#86a396',
        border: '#23382e',
      },
      light: {
        bg: '#ffffff',
        surface: '#f3f7f4',
        elevated: '#e8f1eb',
        primary: '#15803d',
        onPrimary: '#ffffff',
        secondary: '#d97706',
        text: '#0f1f17',
        textMuted: '#5b7667',
        border: '#d5e5db',
      },
    },
  },
];

export const TEMPLATES_BY_ID = Object.fromEntries(
  TEMPLATES.map((tpl) => [tpl.id, tpl])
);

export const normalizeTemplateId = (id) => {
  if (typeof id === 'string' && TEMPLATE_IDS.includes(id)) {
    return id;
  }
  return DEFAULT_TEMPLATE_ID;
};

export const getTemplateMeta = (id) => {
  const normalized = normalizeTemplateId(id);
  return TEMPLATES_BY_ID[normalized] || TEMPLATES[0];
};
