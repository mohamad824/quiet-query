// Local no-auth proxy chaining to upstream https_proxy (with auth), for
// headless Chrome which cannot take proxy credentials in --proxy-server.
import { createServer, connect } from 'node:net';
const up = new URL(process.env.https_proxy);
const auth = 'Basic ' + Buffer.from(decodeURIComponent(up.username) + ':' + decodeURIComponent(up.password)).toString('base64');
createServer((client) => {
  let buf = Buffer.alloc(0);
  const onData = (d) => {
    buf = Buffer.concat([buf, d]);
    const end = buf.indexOf('\r\n\r\n');
    if (end === -1) return;
    client.off('data', onData);
    const head = buf.subarray(0, end).toString();
    const rest = buf.subarray(end + 4);
    const [method, target] = head.split(' ');
    const upstream = connect(Number(up.port), up.hostname, () => {
      if (method === 'CONNECT') {
        upstream.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\nProxy-Authorization: ${auth}\r\n\r\n`);
        let ub = Buffer.alloc(0);
        const onUp = (ud) => {
          ub = Buffer.concat([ub, ud]);
          const ue = ub.indexOf('\r\n\r\n');
          if (ue === -1) return;
          upstream.off('data', onUp);
          const status = ub.subarray(0, ue).toString().split('\r\n')[0];
          if (!/ 200 /.test(status)) { client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); upstream.destroy(); return; }
          client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
          const leftover = ub.subarray(ue + 4);
          if (leftover.length) client.write(leftover);
          if (rest.length) upstream.write(rest);
          client.pipe(upstream); upstream.pipe(client);
        };
        upstream.on('data', onUp);
      } else {
        // plain HTTP proxy request: forward with auth header injected
        const lines = head.split('\r\n');
        lines.splice(1, 0, `Proxy-Authorization: ${auth}`);
        upstream.write(lines.join('\r\n') + '\r\n\r\n');
        if (rest.length) upstream.write(rest);
        client.pipe(upstream); upstream.pipe(client);
      }
    });
    upstream.on('error', () => client.destroy());
    client.on('error', () => upstream.destroy());
  };
  client.on('data', onData);
}).listen(3129, '127.0.0.1', () => console.log('chain proxy on 127.0.0.1:3129'));
