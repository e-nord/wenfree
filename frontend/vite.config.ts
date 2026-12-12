import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    base: '/wenfree/',
    plugins: [
      tailwindcss(),
      react(),
      {
        name: 'trailing-slash-redirect',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            if (req.url === '/wenfree') {
              res.statusCode = 301;
              res.setHeader('Location', '/wenfree/');
              res.end();
            } else {
              next();
            }
          });
        }
      }
    ],
    server: {
      host: true,
      allowedHosts: (env.VITE_ALLOWED_HOSTS || 'localhost').split(','),
      proxy: {
        '/wenfree/api': {
          target: env.VITE_API_PROXY_TARGET || 'http://localhost:8000',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/wenfree\/api/, '/api')
        }
      }
    }
  };
});
