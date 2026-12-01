import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Modelo padrão do contrato lido do disco pela action de geração (o Dockerfile também copia templates/).
  outputFileTracingIncludes: {
    "/contratos/[id]": ["./templates/**/*"],
    // Motor da NFS-e: esquemas XSD oficiais e o binário WebAssembly do xmllint (o Dockerfile também copia os XSD).
    "/notas-fiscais/**": ["./src/lib/nfse/xsd/**/*", "./node_modules/xmllint-wasm/*.wasm"],
  },
  serverExternalPackages: ["xmllint-wasm", "xml-crypto", "node-forge"],
  experimental: {
    authInterrupts: true,
    serverActions: { bodySizeLimit: "6mb" },
  },
};

export default nextConfig;
