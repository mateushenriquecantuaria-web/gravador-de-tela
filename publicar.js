// Prepara a pasta atualizacao/ que o programa consulta. Uso: npm run publicar -- "novidade 1" "novidade 2"
const fs = require('fs'), zlib = require('zlib'), crypto = require('crypto'), { version } = require('./app/package.json'), motor = require('./package.json').devDependencies.electron;
const b = zlib.gzipSync(fs.readFileSync('saida/app.asar'), { level: 9 }), arquivo = `app-${version}.asar.gz`;
fs.mkdirSync('atualizacao', { recursive: true });
for (const n of fs.readdirSync('atualizacao')) if (/^app-.*\.gz$/.test(n)) fs.rmSync('atualizacao/' + n); // só a última versão fica
fs.writeFileSync('atualizacao/' + arquivo, b);
fs.writeFileSync('atualizacao/versao.json', JSON.stringify({ versao: version, motor, arquivo, tamanho: b.length, sha256: crypto.createHash('sha256').update(b).digest('hex'), novidades: process.argv.slice(2) }, null, 2) + '\n');
console.log(arquivo, b.length);
