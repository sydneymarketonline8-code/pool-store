// Asks for a line of input; typing is hidden (shown as *) in a terminal.
export function ask(prompt) {
  return new Promise(resolve => {
    const stdin = process.stdin;
    process.stdout.write(prompt);
    if (!stdin.isTTY) { // piped input: read one line
      let buf = '';
      stdin.setEncoding('utf8');
      const onData = d => { buf += d; const i = buf.search(/\r?\n/); if (i >= 0) { stdin.off('data', onData); stdin.pause(); process.stdout.write('\n'); resolve(buf.slice(0, i)); } };
      stdin.on('data', onData); stdin.once('end', () => { process.stdout.write('\n'); resolve(buf.trim()); });
      return;
    }
    let pw = '';
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
    const onKey = ch => {
      if (ch === '\u0003') { process.stdout.write('\n'); process.exit(1); }          // Ctrl+C
      if (ch === '\r' || ch === '\n') { stdin.setRawMode(false); stdin.pause(); stdin.off('data', onKey); process.stdout.write('\n'); resolve(pw); return; }
      if (ch === '\u0008' || ch === '\u007f') { if (pw) { pw = pw.slice(0, -1); process.stdout.write('\b \b'); } return; }
      pw += ch; process.stdout.write('*'.repeat(ch.length));
    };
    stdin.on('data', onKey);
  });
}
