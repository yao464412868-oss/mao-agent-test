"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/content/licenses.ts
var licenses_exports = {};
__export(licenses_exports, {
  LIB_ENTRIES: () => LIB_ENTRIES,
  LICENSE_ABSTRACT: () => LICENSE_ABSTRACT,
  MODEL_ENTRIES: () => MODEL_ENTRIES
});
module.exports = __toCommonJS(licenses_exports);
var MODEL_ENTRIES = [
  {
    name: "Qwen3-0.6B",
    version: "Q4_K_M \xB7 GGUF",
    license: "Apache-2.0",
    holder: "Qwen Team, Alibaba Cloud",
    role: "\u7AEF\u4FA7\u5BF9\u8BDD\u6A21\u578B\uFF08\u53EF\u9009\uFF0C\u968F\u5B89\u88C5\u5305\u5185\u7F6E\uFF09"
  },
  {
    name: "Qwen2.5-1.5B-Instruct",
    version: "Q4 \xB7 GGUF",
    license: "Apache-2.0",
    holder: "Qwen Team, Alibaba Cloud",
    role: "\u7AEF\u4FA7\u5BF9\u8BDD\u6A21\u578B\uFF08\u53EF\u9009\uFF09"
  },
  {
    name: "Qwen3-1.7B",
    version: "Q4 \xB7 GGUF",
    license: "Apache-2.0",
    holder: "Qwen Team, Alibaba Cloud",
    role: "\u7AEF\u4FA7\u5BF9\u8BDD\u6A21\u578B\uFF08\u53EF\u9009\uFF09"
  },
  {
    name: "MiniCPM5-1B",
    version: "Q4_K_M \xB7 GGUF",
    license: "Apache-2.0",
    holder: "OpenBMB\uFF08\u9762\u58C1\u667A\u80FD\uFF09",
    role: "\u7AEF\u4FA7\u5BF9\u8BDD\u6A21\u578B\uFF08\u53EF\u9009\uFF09"
  }
];
var LIB_ENTRIES = [
  {
    name: "llama.cpp",
    license: "MIT",
    holder: "The ggml authors",
    role: "\u7AEF\u4FA7\u6A21\u578B\u63A8\u7406\u5F15\u64CE\uFF08libmaollm.so\uFF09"
  },
  {
    name: "uni-app",
    license: "Apache-2.0",
    holder: "DCloud\uFF08\u6570\u5B57\u5929\u5802\uFF09",
    role: "\u8DE8\u7AEF\u5E94\u7528\u6846\u67B6"
  },
  {
    name: "Vue.js",
    version: "3.x",
    license: "MIT",
    holder: "Evan You \u53CA Vue \u8D21\u732E\u8005",
    role: "\u754C\u9762\u6846\u67B6"
  },
  {
    name: "vue-i18n",
    license: "MIT",
    holder: "Vue I18n \u8D21\u732E\u8005",
    role: "\u591A\u8BED\u8A00\u652F\u6301"
  }
];
var LICENSE_ABSTRACT = {
  "Apache-2.0": [
    "\u5141\u8BB8\u5546\u7528\u3001\u4FEE\u6539\u4E0E\u518D\u5206\u53D1\uFF0C\u5305\u62EC\u95ED\u6E90\u5206\u53D1\u3002",
    "\u518D\u5206\u53D1\u65F6\u5FC5\u987B\u968F\u9644\u672C\u8BB8\u53EF\u8BC1\u526F\u672C\uFF0C\u5E76\u4FDD\u7559\u7248\u6743\u3001\u4E13\u5229\u3001\u5546\u6807\u4E0E\u7F72\u540D\u58F0\u660E\u3002",
    "\u82E5\u4E0A\u6E38\u63D0\u4F9B NOTICE \u6587\u4EF6\uFF0C\u987B\u4E00\u5E76\u5305\u542B\u3002",
    "\u4E0D\u63D0\u4F9B\u4EFB\u4F55\u62C5\u4FDD\uFF1B\u8BB8\u53EF\u4EBA\u4E0D\u627F\u62C5\u56E0\u4F7F\u7528\u4EA7\u751F\u7684\u8D23\u4EFB\u3002",
    "\u4E0D\u542B\u5546\u6807\u6388\u6743\uFF1A\u4E0D\u5F97\u4F7F\u7528\u4E0A\u6E38\u540D\u79F0\u6216\u6807\u8BC6\u6697\u793A\u80CC\u4E66\u3002"
  ],
  MIT: [
    "\u5141\u8BB8\u4F7F\u7528\u3001\u590D\u5236\u3001\u4FEE\u6539\u3001\u5408\u5E76\u3001\u51FA\u7248\u3001\u5206\u53D1\u3001\u518D\u6388\u6743\u4E0E\u9500\u552E\u3002",
    "\u552F\u4E00\u6761\u4EF6\uFF1A\u5728\u6240\u6709\u526F\u672C\u6216\u5B9E\u8D28\u90E8\u5206\u4E2D\u4FDD\u7559\u7248\u6743\u58F0\u660E\u4E0E\u672C\u8BB8\u53EF\u58F0\u660E\u3002",
    "\u4E0D\u63D0\u4F9B\u4EFB\u4F55\u62C5\u4FDD\uFF1B\u4F5C\u8005\u4E0D\u627F\u62C5\u56E0\u4F7F\u7528\u4EA7\u751F\u7684\u8D23\u4EFB\u3002"
  ]
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  LIB_ENTRIES,
  LICENSE_ABSTRACT,
  MODEL_ENTRIES
});
