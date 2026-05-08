#!/usr/bin/env node
'use strict';

const { main } = require('./src/cli');
main(process.argv).catch(err => {
  console.error('claude-code-costs error:', err.message);
  if (process.env.DEBUG_COSTS) console.error(err.stack);
  process.exit(1);
});
