/** Esquema de URLs públicas del sitio nuevo. Cambiar aquí si el front usa otro esquema. */
export const villaPath = (slug: string) => `/villas/${slug}`;
export const experiencePath = (slug: string) => `/experiences/${slug}`;
export const pagePath = (slug: string) => `/${slug.replace(/^\//, '')}`;
