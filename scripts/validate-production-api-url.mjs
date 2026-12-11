const value = process.env.VITE_AGATHA_API_BASE_URL?.trim();

if (!value) {
  throw new Error('Defina a variável GitHub Actions AGATHA_API_BASE_URL com o URL público da API.');
}

let url;
try {
  url = new URL(value);
} catch {
  throw new Error('AGATHA_API_BASE_URL tem de ser um URL absoluto.');
}

const localHost = ['localhost', '127.0.0.1', '::1'].includes(url.hostname.toLowerCase());
if (
  url.protocol !== 'https:'
  || localHost
  || url.username
  || url.password
  || url.pathname.replace(/\/$/, '') !== '/api/v1'
  || url.search
  || url.hash
) {
  throw new Error('AGATHA_API_BASE_URL deve usar HTTPS e terminar em /api/v1.');
}
