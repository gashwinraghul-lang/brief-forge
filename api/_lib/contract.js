import { readFileSync } from 'node:fs';

const contractPath = new URL('../../shared/contract.json', import.meta.url);
const contract = JSON.parse(readFileSync(contractPath, 'utf8'));

export default contract;

