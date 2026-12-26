if (process.env.NODE_ENV !== 'development') {
  throw new Error('Seeding is available only in development.');
}
console.log('No ERP seed records are configured. No database writes were made.');
