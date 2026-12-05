'use strict';
// Stand-in for stream-json 1.x's jsonl/Parser, the only part minio 8 requires (bucket notifications). The real package's
// releases minio can load carry GHSA-mjw6-4jj6-33hc in code minio never calls; this keeps only the line parser.
const { Transform } = require('node:stream');

function make() {
  let rest = '';
  let index = 0;
  const parse = (line, push) => {
    if (line.trim()) push({ key: index++, value: JSON.parse(line) });
  };
  return new Transform({
    readableObjectMode: true,
    transform(chunk, _enc, done) {
      const lines = (rest + chunk.toString('utf8')).split('\n');
      rest = lines.pop();
      try {
        for (const line of lines) parse(line, (x) => this.push(x));
        done();
      } catch (e) {
        done(e);
      }
    },
    flush(done) {
      try {
        parse(rest, (x) => this.push(x));
        done();
      } catch (e) {
        done(e);
      }
    },
  });
}

module.exports = { make, parser: make };
