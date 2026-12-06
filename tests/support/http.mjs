import { createServer } from 'node:http';
import { Duplex } from 'node:stream';

// Pass requests through Node's HTTP parser without binding a local TCP port.
export function appRequest(app) {
  const server = createServer(app);
  return (method, pathname, { sid, body, accept = '*/*' } = {}) => new Promise((resolve, reject) => {
    let raw = '';
    const socket = new Duplex({
      read() {},
      write(chunk, _encoding, done) { raw += chunk.toString(); done(); }
    });
    socket.setTimeout = () => socket;
    socket.once('error', reject);
    socket.once('finish', () => {
      const separator = raw.indexOf('\r\n\r\n');
      const [statusLine, ...headerLines] = raw.slice(0, separator).split('\r\n');
      const headers = Object.fromEntries(headerLines.map(line => {
        const index = line.indexOf(':');
        return [line.slice(0, index).toLowerCase(), line.slice(index + 1).trim()];
      }));
      resolve({ status: Number(statusLine.split(' ')[1]), headers, text: raw.slice(separator + 4) });
    });
    const payload = body === undefined ? '' : JSON.stringify(body);
    const headers = ['Host: localhost', 'Connection: close', 'Accept: ' + accept];
    if (sid) headers.push('X-Session-Id: ' + sid);
    if (payload) headers.push('Content-Type: application/json', 'Content-Length: ' + Buffer.byteLength(payload));
    server.emit('connection', socket);
    socket.push([method + ' ' + pathname + ' HTTP/1.1', ...headers, '', payload].join('\r\n'));
  });
}
