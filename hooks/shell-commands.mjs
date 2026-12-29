import { basename } from "node:path";

const REDIRECTION = /^(?:&>>|&>|<<<|<<-|<<|<>|<&|>>|>&|>\||[<>])/;
const WRAPPER_OPTIONS = {
  command: [], builtin: [], exec: ["-a"], nohup: [],
  env: ["-u", "--unset", "-C", "--chdir"],
  time: ["-f", "--format", "-o", "--output"],
  timeout: ["-s", "--signal", "-k", "--kill-after"],
  nice: ["-n", "--adjustment"],
  stdbuf: ["-i", "-o", "-e", "--input", "--output", "--error"],
  ionice: ["-c", "-n", "-p", "-P", "-u", "--class", "--classdata", "--pid", "--pgid", "--uid"],
  xargs: ["-a", "-d", "-E", "-I", "-L", "-n", "-P", "-s", "-R", "-S", "-J", "--arg-file", "--delimiter", "--eof", "--replace", "--max-lines", "--max-args", "--max-procs", "--max-chars", "--process-slot-var"],
  sudo: ["-C", "-D", "-g", "-h", "-p", "-R", "-r", "-t", "-T", "-U", "-u", "--close-from", "--chdir", "--group", "--host", "--prompt", "--chroot", "--role", "--type", "--command-timeout", "--other-user", "--user"],
};
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "fish"]);

export function shellCommands(source) {
  let i = 0;

  function* scan(end) {
    let words = [];
    let redirects = [];
    let heredocs = [];
    let word;
    let quote;
    let redirect;
    let descriptor;
    const add = (text) => { word = (word ?? "") + text; };
    const finishWord = () => {
      if (word === undefined) return;
      if (redirect) {
        redirects.push([redirect, word, descriptor]);
        if (redirect === "<<" || redirect === "<<-") heredocs.push([word, redirect === "<<-"]);
        redirect = undefined;
      } else words.push(word);
      word = undefined;
    };
    function* finishCommand(separator) {
      finishWord();
      const first = words.findIndex((value) => !/^\w+=/.test(value));
      const args = first < 0 ? [] : words.slice(first);
      let pipedArgs = false;
      let directory;
      while (args.length) {
        const wrapper = basename(args[0]);
        if (/^(?:if|then|elif|else|while|until|do|!|\{)$/.test(wrapper)) {
          args.shift();
          continue;
        }
        if (!Object.hasOwn(WRAPPER_OPTIONS, wrapper)) break;
        args.shift();
        if (wrapper === "xargs") pipedArgs = true;
        while (/^\w+=|^-/.test(args[0] ?? "")) {
          const arg = args.shift();
          if (arg === "--") break;
          const option = WRAPPER_OPTIONS[wrapper].find((opt) => arg === opt
            || (opt.startsWith("--") ? arg.startsWith(`${opt}=`) : arg.startsWith(opt)));
          if (!option) continue;
          const value = arg === option ? args.shift() : arg.slice(option.length + Number(option.startsWith("--")));
          if (option === "--chdir" || (wrapper === "sudo" && option === "-D") || (wrapper === "env" && option === "-C")) directory = value;
        }
        if (wrapper === "timeout") {
          args.shift();
          if (args[0] === "--") args.shift();
        }
      }
      const [executable, ...params] = args;
      const name = executable && basename(executable);
      if (name || redirects.length) yield { name, args: params, redirects, separator, pipedArgs, directory };
      const script = SHELLS.has(name) ? params.findIndex((value) => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(value)) : -1;
      if (script >= 0 && params[script + 1]) {
        yield { scope: "enter" };
        yield* shellCommands(params[script + 1]);
        yield { scope: "exit" };
      }
      words = [];
      redirects = [];
      if (separator !== "\n") return;
      for (const [delimiter, stripTabs] of heredocs) {
        while (i < source.length) {
          const next = source.indexOf("\n", i);
          const line = source.slice(i, next === -1 ? undefined : next);
          i = next === -1 ? source.length : next + 1;
          if ((stripTabs ? line.replace(/^\t+/, "") : line) === delimiter) break;
        }
      }
      heredocs = [];
    }

    while (i < source.length) {
      const char = source[i++];
      if (quote === "'") {
        if (char === quote) quote = undefined;
        else add(char);
      } else if (char === "\\" && i < source.length && (!quote || '$`"\\\n'.includes(source[i]))) {
        if (source[i] !== "\n") add(source[i]);
        i++;
      } else if (!quote && char === end) {
        yield* finishCommand(char);
        return;
      } else if (char === "`" || (char === "$" && source[i] === "(")) {
        if (char === "$") i++;
        yield { scope: "enter" };
        yield* scan(char === "`" ? char : ")");
        yield { scope: "exit" };
        add("\0");
      } else if (quote) {
        if (char === quote) quote = undefined;
        else add(char);
      } else if (char === "'" || char === '"') {
        quote = char;
        add("");
      } else if (char === "#" && word === undefined) {
        const next = source.indexOf("\n", i);
        i = next === -1 ? source.length : next;
      } else if (char === "(" && word === undefined) {
        yield { scope: "enter" };
        yield* scan(")");
        yield { scope: "exit" };
      } else if (char === ">" || char === "<" || (char === "&" && source[i] === ">")) {
        const fd = /^[0-9]+$/.test(word ?? "") ? word : undefined;
        if (!fd) finishWord();
        word = undefined;
        descriptor = fd;
        redirect = REDIRECTION.exec(source.slice(i - 1))[0];
        i += redirect.length - 1;
      } else if ("\n;|&)".includes(char)) {
        const separator = char === source[i] && "|&".includes(char) ? char + source[i++] : char;
        yield* finishCommand(separator);
      } else if (/\s/.test(char)) {
        finishWord();
      } else {
        add(char);
      }
    }
    yield* finishCommand("");
  }

  return scan();
}
