// The slice of the ERC-7984 wrapper (cUSDTMock) and of the ACL that the app and bots call.

export const confidentialTokenAbi = [
  { type: "function", name: "confidentialBalanceOf", stateMutability: "view", inputs: [{ name: "account", type: "address" }], outputs: [{ type: "bytes32" }] },
  { type: "function", name: "isOperator", stateMutability: "view", inputs: [{ name: "holder", type: "address" }, { name: "spender", type: "address" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "setOperator", stateMutability: "nonpayable", inputs: [{ name: "operator", type: "address" }, { name: "until", type: "uint48" }], outputs: [] },
  {
    type: "function",
    name: "confidentialTransferAndCall",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "encryptedAmount", type: "bytes32" },
      { name: "inputProof", type: "bytes" },
      { name: "data", type: "bytes" },
    ],
    outputs: [{ type: "bytes32" }],
  },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
] as const

export const aclAbi = [
  { type: "function", name: "isAllowed", stateMutability: "view", inputs: [{ name: "handle", type: "bytes32" }, { name: "account", type: "address" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "isAllowedForDecryption", stateMutability: "view", inputs: [{ name: "handle", type: "bytes32" }], outputs: [{ type: "bool" }] },
] as const

export const kmsVerifierAbi = [
  {
    type: "function",
    name: "verifyDecryptionEIP712KMSSignatures",
    stateMutability: "nonpayable",
    inputs: [
      { name: "handlesList", type: "bytes32[]" },
      { name: "decryptedResult", type: "bytes" },
      { name: "decryptionProof", type: "bytes" },
    ],
    outputs: [{ type: "bool" }],
  },
] as const
