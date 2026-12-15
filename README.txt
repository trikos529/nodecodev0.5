NodeCode Studio project: Untitled Project

project.json      settings, graph list, enabled snippets
nodecode_ir/*.json  graph IR (nodes, edges, output hash)
src/*.js           generated / adoptable code
library/*.json    snippet collections used by the graphs

Each IR file records the FNV-1a hash of its output; opening the project in
NodeCode Studio compares that hash with src/ and offers a diff when they differ.
