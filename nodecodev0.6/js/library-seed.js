/* NodeCode Studio v0.6 — seed snippet collections.
   Written into library/<id>.json on first run (see storage.seedLibrary).
   Node ids are matched across languages so one graph can emit two files. */
(function () {
  'use strict';
  const NC = (window.NC = window.NC || {});

  function f(label, type, ui, def, options) {
    const out = { label: label, ui: ui || 'text', type: type || 'any', default: def == null ? '' : String(def) };
    if (options) out.options = options;
    return out;
  }

  function n(id, label, category, kind, template, fields, extra) {
    const out = { id: id, label: label, category: category, kind: kind, template: template };
    if (fields) out.fields = fields;
    if (extra) for (const k of Object.keys(extra)) out[k] = extra[k];
    return out;
  }

  /* ---------- JavaScript ---------- */
  const js = {
    format: 'nodecode-collection/1',
    id: 'js-core',
    name: 'JavaScript Core',
    language: 'javascript',
    languageLabel: 'JavaScript',
    extension: 'js',
    indent: '2',
    comment: '//',
    emptyBody: '',
    color: '#c9b458',
    description: 'Flow, values and output for JavaScript.',
    categories: { Flow: '#c9b458', Values: '#6a9bd9', Output: '#c07a3f', Functions: '#8c7ad9', Text: '#7d8fa8' },
    nodes: [
      n('if', 'If', 'Flow', 'statement', 'if (${condition}) {\n@{body}\n}', { condition: f('condition', 'boolean', 'text', 'true') }, { aliases: ['when', 'cond'] }),
      n('else', 'Else', 'Flow', 'statement', 'else {\n@{body}\n}', null, { noExecIn: true, aliases: ['otherwise'] }),
      n('while', 'While', 'Flow', 'statement', 'while (${condition}) {\n@{body}\n}', { condition: f('condition', 'boolean', 'text', 'true') }, { aliases: ['loop'] }),
      n('for', 'For', 'Flow', 'statement', 'for (let ${i} = ${from}; ${i} < ${to}; ${i}++) {\n@{body}\n}', {
        i: f('i', 'string', 'text', 'i'), from: f('from', 'number', 'text', '0'), to: f('to', 'number', 'text', '10')
      }, { aliases: ['repeat', 'range'] }),
      n('func', 'Function', 'Functions', 'statement', 'function ${name}(${params}) {\n@{body}\n}', {
        name: f('name', 'string', 'text', 'run'), params: f('params', 'string', 'text', '')
      }, { scope: 'function', aliases: ['def', 'fn'] }),
      n('return', 'Return', 'Functions', 'statement', 'return ${value?}', { value: f('value', 'any', 'text', '') }, { aliases: ['result'] }),
      n('print', 'Print', 'Output', 'statement', 'console.log(${text})', { text: f('text', 'string', 'text', '"Hello"') }, { aliases: ['log', 'echo', 'puts'] }),
      n('setvar', 'Set variable', 'Values', 'statement', 'let ${name} = ${value}', {
        name: f('name', 'string', 'text', 'x'), value: f('value', 'any', 'text', '0')
      }, { aliases: ['let', 'assign', 'var'] }),
      n('call', 'Call', 'Functions', 'statement', '${callee}(${args?})', {
        callee: f('callee', 'string', 'text', 'run'), args: f('args', 'string', 'text', '')
      }, { aliases: ['invoke'] }),
      n('comment', 'Comment', 'Text', 'statement', '// ${text}', { text: f('text', 'string', 'text', 'note') }, { noExecOut: true, aliases: ['note'] }),
      n('number', 'Number', 'Values', 'expression', '${value}', { value: f('value', 'number', 'number', '0') }, { outputType: 'number', aliases: ['num', 'int', 'float'] }),
      n('string', 'String', 'Values', 'expression', '"${value}"', { value: f('value', 'string', 'text', 'text') }, { outputType: 'string', aliases: ['text', 'str'] }),
      n('bool', 'Boolean', 'Values', 'expression', '${value}', {
        value: f('value', 'boolean', 'select', 'true', ['true', 'false'])
      }, { outputType: 'boolean', aliases: ['flag'] }),
      n('binary', 'Binary op', 'Values', 'expression', '${left} ${op} ${right}', {
        left: f('left', 'any', 'text', 'a'),
        op: f('op', 'string', 'select', '+', ['+', '-', '*', '/', '%', '==', '!=', '&&', '||']),
        right: f('right', 'any', 'text', 'b')
      }, { outputType: 'any', aliases: ['math', 'compare'] }),
      n('ident', 'Identifier', 'Values', 'expression', '${name}', { name: f('name', 'string', 'text', 'value') }, { outputType: 'any', aliases: ['ref', 'var'] })
    ]
  };

  /* ---------- C++ ---------- */
  const cpp = {
    format: 'nodecode-collection/1',
    id: 'cpp-core',
    name: 'C++ Core',
    language: 'cpp',
    languageLabel: 'C++',
    extension: 'cpp',
    indent: '4',
    comment: '//',
    emptyBody: '',
    color: '#5b9bd5',
    description: 'std::cout, loops and functions for C++.',
    categories: { Flow: '#5b9bd5', Values: '#6a9bd9', Output: '#c07a3f', Functions: '#8c7ad9', Text: '#7d8fa8', Preprocessor: '#8f8f6a' },
    nodes: [
      n('include', 'Include', 'Preprocessor', 'statement', '#include <${header}>', { header: f('header', 'string', 'text', 'iostream') }, { noExecIn: true, aliases: ['import', 'require'] }),
      n('if', 'If', 'Flow', 'statement', 'if (${condition}) {\n@{body}\n}', { condition: f('condition', 'boolean', 'text', 'true') }, { aliases: ['when', 'cond'] }),
      n('else', 'Else', 'Flow', 'statement', 'else {\n@{body}\n}', null, { noExecIn: true, aliases: ['otherwise'] }),
      n('while', 'While', 'Flow', 'statement', 'while (${condition}) {\n@{body}\n}', { condition: f('condition', 'boolean', 'text', 'true') }, { aliases: ['loop'] }),
      n('for', 'For', 'Flow', 'statement', 'for (int ${i} = ${from}; ${i} < ${to}; ++${i}) {\n@{body}\n}', {
        i: f('i', 'string', 'text', 'i'), from: f('from', 'number', 'text', '0'), to: f('to', 'number', 'text', '10')
      }, { aliases: ['repeat', 'range'] }),
      n('func', 'Function', 'Functions', 'statement', 'void ${name}(${params}) {\n@{body}\n}', {
        name: f('name', 'string', 'text', 'run'), params: f('params', 'string', 'text', '')
      }, { scope: 'function', aliases: ['def', 'fn'] }),
      n('return', 'Return', 'Functions', 'statement', 'return ${value?};', { value: f('value', 'any', 'text', '') }, { aliases: ['result'] }),
      n('print', 'Print', 'Output', 'statement', 'std::cout << ${text} << std::endl;', { text: f('text', 'string', 'text', '"Hello"') }, { aliases: ['cout', 'puts', 'echo', 'log'] }),
      n('setvar', 'Set variable', 'Values', 'statement', 'auto ${name} = ${value};', {
        name: f('name', 'string', 'text', 'x'), value: f('value', 'any', 'text', '0')
      }, { aliases: ['let', 'assign', 'var'] }),
      n('call', 'Call', 'Functions', 'statement', '${callee}(${args?});', {
        callee: f('callee', 'string', 'text', 'run'), args: f('args', 'string', 'text', '')
      }, { aliases: ['invoke'] }),
      n('comment', 'Comment', 'Text', 'statement', '// ${text}', { text: f('text', 'string', 'text', 'note') }, { noExecOut: true, aliases: ['note'] }),
      n('number', 'Number', 'Values', 'expression', '${value}', { value: f('value', 'number', 'number', '0') }, { outputType: 'number', aliases: ['num', 'int', 'float'] }),
      n('string', 'String', 'Values', 'expression', '"${value}"', { value: f('value', 'string', 'text', 'text') }, { outputType: 'string', aliases: ['text', 'str'] }),
      n('bool', 'Boolean', 'Values', 'expression', '${value}', {
        value: f('value', 'boolean', 'select', 'true', ['true', 'false'])
      }, { outputType: 'boolean', aliases: ['flag'] }),
      n('binary', 'Binary op', 'Values', 'expression', '${left} ${op} ${right}', {
        left: f('left', 'any', 'text', 'a'),
        op: f('op', 'string', 'select', '+', ['+', '-', '*', '/', '%', '==', '!=', '&&', '||']),
        right: f('right', 'any', 'text', 'b')
      }, { outputType: 'any', aliases: ['math', 'compare'] }),
      n('ident', 'Identifier', 'Values', 'expression', '${name}', { name: f('name', 'string', 'text', 'value') }, { outputType: 'any', aliases: ['ref', 'var'] })
    ]
  };

  /* ---------- Python ---------- */
  const py = {
    format: 'nodecode-collection/1',
    id: 'python-core',
    name: 'Python Core',
    language: 'python',
    languageLabel: 'Python',
    extension: 'py',
    indent: '4',
    comment: '#',
    emptyBody: 'pass',
    color: '#3f7fbf',
    description: 'Python flow, values and output.',
    categories: { Flow: '#3f7fbf', Values: '#6a9bd9', Output: '#c07a3f', Functions: '#8c7ad9', Text: '#7d8fa8' },
    nodes: [
      n('if', 'If', 'Flow', 'statement', 'if ${condition}:\n@{body}', { condition: f('condition', 'boolean', 'text', 'True') }, { aliases: ['when', 'cond'] }),
      n('elif', 'Else if', 'Flow', 'statement', 'elif ${condition}:\n@{body}', { condition: f('condition', 'boolean', 'text', 'True') }, { noExecIn: true, aliases: ['elseif'] }),
      n('else', 'Else', 'Flow', 'statement', 'else:\n@{body}', null, { noExecIn: true, aliases: ['otherwise'] }),
      n('while', 'While', 'Flow', 'statement', 'while ${condition}:\n@{body}', { condition: f('condition', 'boolean', 'text', 'True') }, { aliases: ['loop'] }),
      n('for', 'For', 'Flow', 'statement', 'for ${i} in range(${from}, ${to}):\n@{body}', {
        i: f('i', 'string', 'text', 'i'), from: f('from', 'number', 'text', '0'), to: f('to', 'number', 'text', '10')
      }, { aliases: ['repeat', 'range'] }),
      n('func', 'Function', 'Functions', 'statement', 'def ${name}(${params}):\n@{body}', {
        name: f('name', 'string', 'text', 'run'), params: f('params', 'string', 'text', '')
      }, { scope: 'function', aliases: ['def', 'fn'] }),
      n('return', 'Return', 'Functions', 'statement', 'return ${value?}', { value: f('value', 'any', 'text', '') }, { aliases: ['result'] }),
      n('print', 'Print', 'Output', 'statement', 'print(${text})', { text: f('text', 'string', 'text', '"Hello"') }, { aliases: ['log', 'echo', 'puts'] }),
      n('setvar', 'Set variable', 'Values', 'statement', '${name} = ${value}', {
        name: f('name', 'string', 'text', 'x'), value: f('value', 'any', 'text', '0')
      }, { aliases: ['let', 'assign', 'var'] }),
      n('call', 'Call', 'Functions', 'statement', '${callee}(${args?})', {
        callee: f('callee', 'string', 'text', 'run'), args: f('args', 'string', 'text', '')
      }, { aliases: ['invoke'] }),
      n('comment', 'Comment', 'Text', 'statement', '# ${text}', { text: f('text', 'string', 'text', 'note') }, { noExecOut: true, aliases: ['note'] }),
      n('number', 'Number', 'Values', 'expression', '${value}', { value: f('value', 'number', 'number', '0') }, { outputType: 'number', aliases: ['num', 'int', 'float'] }),
      n('string', 'String', 'Values', 'expression', '"${value}"', { value: f('value', 'string', 'text', 'text') }, { outputType: 'string', aliases: ['text', 'str'] }),
      n('bool', 'Boolean', 'Values', 'expression', '${value}', {
        value: f('value', 'boolean', 'select', 'True', ['True', 'False'])
      }, { outputType: 'boolean', aliases: ['flag'] }),
      n('binary', 'Binary op', 'Values', 'expression', '${left} ${op} ${right}', {
        left: f('left', 'any', 'text', 'a'),
        op: f('op', 'string', 'select', '+', ['+', '-', '*', '/', '%', '==', '!=', 'and', 'or']),
        right: f('right', 'any', 'text', 'b')
      }, { outputType: 'any', aliases: ['math', 'compare'] }),
      n('ident', 'Identifier', 'Values', 'expression', '${name}', { name: f('name', 'string', 'text', 'value') }, { outputType: 'any', aliases: ['ref', 'var'] })
    ]
  };

  /* ---------- Kotlin ---------- */
  const kt = {
    format: 'nodecode-collection/1',
    id: 'kotlin-core',
    name: 'Kotlin Core',
    language: 'kotlin',
    languageLabel: 'Kotlin',
    extension: 'kt',
    indent: '4',
    comment: '//',
    emptyBody: '',
    color: '#a97bd9',
    description: 'Kotlin pack with ids matched to Swift.',
    categories: { Flow: '#a97bd9', Values: '#6a9bd9', Output: '#c07a3f', Functions: '#8c7ad9', Text: '#7d8fa8' },
    nodes: [
      n('if', 'If', 'Flow', 'statement', 'if (${condition}) {\n@{body}\n}', { condition: f('condition', 'boolean', 'text', 'true') }, { aliases: ['when', 'cond'] }),
      n('else', 'Else', 'Flow', 'statement', 'else {\n@{body}\n}', null, { noExecIn: true, aliases: ['otherwise'] }),
      n('while', 'While', 'Flow', 'statement', 'while (${condition}) {\n@{body}\n}', { condition: f('condition', 'boolean', 'text', 'true') }, { aliases: ['loop'] }),
      n('for', 'For', 'Flow', 'statement', 'for (${i} in ${from}..${to}) {\n@{body}\n}', {
        i: f('i', 'string', 'text', 'i'), from: f('from', 'number', 'text', '0'), to: f('to', 'number', 'text', '10')
      }, { aliases: ['repeat', 'range'] }),
      n('func', 'Function', 'Functions', 'statement', 'fun ${name}(${params}) {\n@{body}\n}', {
        name: f('name', 'string', 'text', 'run'), params: f('params', 'string', 'text', '')
      }, { scope: 'function', aliases: ['def', 'fn'] }),
      n('return', 'Return', 'Functions', 'statement', 'return ${value?}', { value: f('value', 'any', 'text', '') }, { aliases: ['result'] }),
      n('print', 'Print', 'Output', 'statement', 'println(${text})', { text: f('text', 'string', 'text', '"Hello"') }, { aliases: ['log', 'echo', 'puts'] }),
      n('setvar', 'Set variable', 'Values', 'statement', 'val ${name} = ${value}', {
        name: f('name', 'string', 'text', 'x'), value: f('value', 'any', 'text', '0')
      }, { aliases: ['let', 'assign', 'var'] }),
      n('call', 'Call', 'Functions', 'statement', '${callee}(${args?})', {
        callee: f('callee', 'string', 'text', 'run'), args: f('args', 'string', 'text', '')
      }, { aliases: ['invoke'] }),
      n('comment', 'Comment', 'Text', 'statement', '// ${text}', { text: f('text', 'string', 'text', 'note') }, { noExecOut: true, aliases: ['note'] }),
      n('number', 'Number', 'Values', 'expression', '${value}', { value: f('value', 'number', 'number', '0') }, { outputType: 'number', aliases: ['num', 'int', 'float'] }),
      n('string', 'String', 'Values', 'expression', '"${value}"', { value: f('value', 'string', 'text', 'text') }, { outputType: 'string', aliases: ['text', 'str'] }),
      n('bool', 'Boolean', 'Values', 'expression', '${value}', {
        value: f('value', 'boolean', 'select', 'true', ['true', 'false'])
      }, { outputType: 'boolean', aliases: ['flag'] }),
      n('binary', 'Binary op', 'Values', 'expression', '${left} ${op} ${right}', {
        left: f('left', 'any', 'text', 'a'),
        op: f('op', 'string', 'select', '+', ['+', '-', '*', '/', '%', '==', '!=', '&&', '||']),
        right: f('right', 'any', 'text', 'b')
      }, { outputType: 'any', aliases: ['math', 'compare'] }),
      n('ident', 'Identifier', 'Values', 'expression', '${name}', { name: f('name', 'string', 'text', 'value') }, { outputType: 'any', aliases: ['ref', 'var'] })
    ]
  };

  /* ---------- Swift ---------- */
  const swift = {
    format: 'nodecode-collection/1',
    id: 'swift-core',
    name: 'Swift Core',
    language: 'swift',
    languageLabel: 'Swift',
    extension: 'swift',
    indent: '4',
    comment: '//',
    emptyBody: '',
    color: '#d98c6a',
    description: 'Swift pack with ids matched to Kotlin.',
    categories: { Flow: '#d98c6a', Values: '#6a9bd9', Output: '#c07a3f', Functions: '#8c7ad9', Text: '#7d8fa8' },
    nodes: [
      n('if', 'If', 'Flow', 'statement', 'if ${condition} {\n@{body}\n}', { condition: f('condition', 'boolean', 'text', 'true') }, { aliases: ['when', 'cond'] }),
      n('else', 'Else', 'Flow', 'statement', 'else {\n@{body}\n}', null, { noExecIn: true, aliases: ['otherwise'] }),
      n('while', 'While', 'Flow', 'statement', 'while ${condition} {\n@{body}\n}', { condition: f('condition', 'boolean', 'text', 'true') }, { aliases: ['loop'] }),
      n('for', 'For', 'Flow', 'statement', 'for ${i} in ${from}..<${to} {\n@{body}\n}', {
        i: f('i', 'string', 'text', 'i'), from: f('from', 'number', 'text', '0'), to: f('to', 'number', 'text', '10')
      }, { aliases: ['repeat', 'range'] }),
      n('func', 'Function', 'Functions', 'statement', 'func ${name}(${params}) {\n@{body}\n}', {
        name: f('name', 'string', 'text', 'run'), params: f('params', 'string', 'text', '')
      }, { scope: 'function', aliases: ['def', 'fn'] }),
      n('return', 'Return', 'Functions', 'statement', 'return ${value?}', { value: f('value', 'any', 'text', '') }, { aliases: ['result'] }),
      n('print', 'Print', 'Output', 'statement', 'print(${text})', { text: f('text', 'string', 'text', '"Hello"') }, { aliases: ['log', 'echo', 'puts'] }),
      n('setvar', 'Set variable', 'Values', 'statement', 'let ${name} = ${value}', {
        name: f('name', 'string', 'text', 'x'), value: f('value', 'any', 'text', '0')
      }, { aliases: ['let', 'assign', 'var'] }),
      n('call', 'Call', 'Functions', 'statement', '${callee}(${args?})', {
        callee: f('callee', 'string', 'text', 'run'), args: f('args', 'string', 'text', '')
      }, { aliases: ['invoke'] }),
      n('comment', 'Comment', 'Text', 'statement', '// ${text}', { text: f('text', 'string', 'text', 'note') }, { noExecOut: true, aliases: ['note'] }),
      n('number', 'Number', 'Values', 'expression', '${value}', { value: f('value', 'number', 'number', '0') }, { outputType: 'number', aliases: ['num', 'int', 'float'] }),
      n('string', 'String', 'Values', 'expression', '"${value}"', { value: f('value', 'string', 'text', 'text') }, { outputType: 'string', aliases: ['text', 'str'] }),
      n('bool', 'Boolean', 'Values', 'expression', '${value}', {
        value: f('value', 'boolean', 'select', 'true', ['true', 'false'])
      }, { outputType: 'boolean', aliases: ['flag'] }),
      n('binary', 'Binary op', 'Values', 'expression', '${left} ${op} ${right}', {
        left: f('left', 'any', 'text', 'a'),
        op: f('op', 'string', 'select', '+', ['+', '-', '*', '/', '%', '==', '!=', '&&', '||']),
        right: f('right', 'any', 'text', 'b')
      }, { outputType: 'any', aliases: ['math', 'compare'] }),
      n('ident', 'Identifier', 'Values', 'expression', '${name}', { name: f('name', 'string', 'text', 'value') }, { outputType: 'any', aliases: ['ref', 'var'] })
    ]
  };

  NC.DEMO_COLLECTION = js;
  NC.EXTRA_COLLECTIONS = [cpp, py, kt, swift];

  NC.DEMO_GRAPH = {
    format: 'nodecode-ir/1',
    graph: 'main',
    nodes: [
      { id: 'n_demo1', snippet: 'js-core/print', x: 120, y: 80, values: { text: '"Hello from NodeCode"' } },
      { id: 'n_demo2', snippet: 'js-core/if', x: 120, y: 200, values: { condition: 'true' } },
      { id: 'n_demo3', snippet: 'js-core/print', x: 420, y: 230, values: { text: '"inside the branch"' } }
    ],
    edges: [
      { id: 'e_demo1', from: { node: 'n_demo2', pin: 'body:body' }, to: { node: 'n_demo3', pin: 'exec' } }
    ],
    view: { x: 80, y: 40, zoom: 0.9 }
  };
})();
