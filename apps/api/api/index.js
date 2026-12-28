// Vercel function: every /api/* request is rewritten here (see vercel.json)
// and handled by the compiled Nest app from `npm run build`.
module.exports = require('../dist/serverless').default;
