// Whatever the environment says, `npm run dev` sends nothing.
process.env.NODE_ENV = 'development'

await import('./server.js')
