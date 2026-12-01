// Tipos de entrada do motor de NFS-e (módulo puro).

export type Ambiente = "homologacao" | "producao";

/** tpAmb da NFS-e Nacional: 1 = produção, 2 = homologação (produção restrita). */
export function codigoAmbiente(a: Ambiente): 1 | 2 {
  return a === "producao" ? 1 : 2;
}

export type EnderecoNacional = {
  cep: string;
  codigoMunicipio: string;
  logradouro: string;
  numero: string;
  complemento?: string;
  bairro: string;
};

export type PrestadorDps = {
  cnpj: string;
  inscricaoMunicipal?: string;
  nome?: string;
  email?: string;
  fone?: string;
  /** 1 não optante, 2 MEI, 3 ME/EPP. */
  opSimpNac: 1 | 2 | 3;
  regApTribSN?: 1 | 2 | 3;
  regEspTrib: number;
};

export type TomadorDps = {
  /** CPF (11) ou CNPJ (14), só dígitos. */
  documento: string;
  nome: string;
  inscricaoMunicipal?: string;
  email?: string;
  endereco?: EnderecoNacional;
};

export type DadosDps = {
  ambiente: Ambiente;
  serie: string;
  numero: number;
  emitidaEm: Date;
  /** Data de competência 'AAAA-MM-DD' (ou 'AAAA-MM' = dia 1, usado no faturamento mensal). */
  competencia: string;
  codigoMunicipioEmissor: string;
  prestador: PrestadorDps;
  tomador: TomadorDps;
  servico: {
    codigoMunicipioPrestacao: string;
    cTribNac: string;
    cTribMun?: string;
    cNBS?: string;
    descricao: string;
  };
  valores: {
    servicoCentavos: number;
    /** 1 tributável, 2 imunidade, 3 exportação, 4 não incidência. */
    tribIssqn: 1 | 2 | 3 | 4;
    /** 1 não retido, 2 retido pelo tomador, 3 retido pelo intermediário. */
    tpRetIssqn: 1 | 2 | 3;
    /** Percentual, ex.: 2 = 2,00%. */
    aliquotaIss?: number;
    /** % aproximado do total de tributos do Simples (alíquota efetiva). Obrigatório para ME/EPP (E0712). */
    percentualTributosSN?: number;
  };
  ibscbs?: { cst: string; cClassTrib: string; cIndOp: string; indFinal: 0 | 1 };
};
