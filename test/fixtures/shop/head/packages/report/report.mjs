import { readFileSync, writeFileSync } from 'node:fs';

const [input, output] = process.argv.slice(2);
const stock = JSON.parse(readFileSync(input, 'utf8'));
const rows = stock.map((s) => [s.sku, s.name, s.price.toFixed(2), String(s.quantity)].join(','));
writeFileSync(output, ['sku,name,price,quantity', ...rows].join('\n') + '\n');
