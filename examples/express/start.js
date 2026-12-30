// Whatever the environment says, `npm start` sends real messages.
process.env.NODE_ENV = 'production'

await import('./server.js')
