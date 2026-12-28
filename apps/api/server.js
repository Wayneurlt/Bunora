// Vercel entrypoint for the "api" service (see the root vercel.json).
// The compiled API in dist/ is produced by the service's build command
// (`npm run build`); this file only has to exist before the build.
module.exports = require('./dist/serverless').default;
