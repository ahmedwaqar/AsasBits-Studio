# Fault-Tree Parser Tools

Run the standalone fault-tree parser with Bun:

```sh
bun tools/parse-ft.js examples/sample.ft
```

The precompiled `tools/parser.js` is committed, so runtime grammar dependencies are not required. Node.js can also run it:

```sh
node tools/parse-ft.js examples/sample.ft
```
