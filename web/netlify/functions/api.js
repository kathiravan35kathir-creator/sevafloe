// Netlify Function: runs the same Express app as the local server.
// netlify.toml sends /api/* here; data lives in Netlify DB (Postgres) via NETLIFY_DATABASE_URL.
const serverless = require('serverless-http');
const { createApp } = require('../../server/app');

const app = createApp({ serveStatic: false });
// Depending on how the request was routed, the path may arrive as /.netlify/functions/api/...; map it back to /api/...
const fixPath = (req, _res, next) => {
  if (req.url.startsWith('/.netlify/functions/api')) req.url = '/api' + req.url.slice('/.netlify/functions/api'.length);
  next();
};
const handler = serverless((req, res) => fixPath(req, res, () => app(req, res)));

exports.handler = async (event, context) => {
  context.callbackWaitsForEmptyEventLoop = false; // keep the DB pool warm between calls
  return handler(event, context);
};
