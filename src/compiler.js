import fs from "fs";
import path from "path";
import solc from "solc";

const CONTRACT_PATH = path.resolve("contracts/KrainTestCounter.sol");
let cachedArtifact = null;

/**
 * Compile KrainTestCounter.sol once per process and return { abi, bytecode }.
 */
export function compileTestContract() {
  if (cachedArtifact) return cachedArtifact;

  if (!fs.existsSync(CONTRACT_PATH)) {
    throw new Error(`File kontrak tidak ditemukan: ${CONTRACT_PATH}`);
  }
  const source = fs.readFileSync(CONTRACT_PATH, "utf8");
  const input = {
    language: "Solidity",
    sources: {
      "KrainTestCounter.sol": { content: source },
    },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      outputSelection: {
        "*": {
          "*": ["abi", "evm.bytecode.object"],
        },
      },
    },
  };

  const output = JSON.parse(solc.compile(JSON.stringify(input)));

  if (output.errors) {
    const fatal = output.errors.filter((e) => e.severity === "error");
    if (fatal.length > 0) {
      throw new Error(
        `Solidity compile error:\n${fatal.map((e) => e.formattedMessage).join("\n")}`
      );
    }
  }

  const contract = output.contracts["KrainTestCounter.sol"]["KrainTestCounter"];
  cachedArtifact = {
    abi: contract.abi,
    bytecode: `0x${contract.evm.bytecode.object}`,
  };
  return cachedArtifact;
}
