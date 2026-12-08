'use strict';
// 测试脚手架：按顺序 require src/js 下的纯逻辑源码（它们都挂到 globalThis.PK），返回命名空间 PK
require('../src/js/00_core.js');
require('../src/js/10_eval.js');
require('../src/js/20_engine.js');
require('../src/js/30_ai.js');

const PK = globalThis.PK;

let checks = 0;
function assert(cond, msg) {
  checks++;
  if (!cond) {
    console.error('  FAIL:', msg);
    console.error('  已通过断言数:', checks - 1);
    process.exit(1);
  }
}
function finish(title) {
  console.log('PASS  %s  (%d 条断言)', title, checks);
}

module.exports = { PK, assert, finish };
