import index from '../index.html';
import coss from '../coss.html';
import shadcn from '../shadcn.html';
import spectrum from '../spectrum.html';

const server = Bun.serve({
  port: 4178,
  routes: {
    '/': index,
    '/index.html': index,
    '/coss.html': coss,
    '/shadcn.html': shadcn,
    '/spectrum.html': spectrum,
    '/r/*': async (req) => {
      const path = new URL(req.url).pathname.slice(1);
      const file = Bun.file(path);
      if (!(await file.exists())) return new Response('Not found', { status: 404 });
      return new Response(file, {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
        },
      });
    },
  },
  development: { hmr: true, console: true },
});

console.log(`blackboard dev server running at ${server.url}`);
