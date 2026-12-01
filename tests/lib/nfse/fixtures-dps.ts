import type { DadosDps } from "@/lib/nfse/tipos";

/** Dados fictícios (CNPJs válidos inventados). */
export function dadosEscritorio(): DadosDps {
  return {
    ambiente: "homologacao",
    serie: "1",
    numero: 42,
    emitidaEm: new Date("2026-12-01T13:00:00-03:00"),
    competencia: "2026-11",
    codigoMunicipioEmissor: "3550308",
    prestador: {
      cnpj: "11222333000181",
      inscricaoMunicipal: "12345678",
      opSimpNac: 3,
      regApTribSN: 1,
      regEspTrib: 0,
    },
    tomador: {
      documento: "11444777000161",
      nome: "Cliente Exemplo Ltda",
      email: "financeiro@exemplo.com.br",
      endereco: {
        cep: "01310100",
        codigoMunicipio: "3550308",
        logradouro: "Avenida Paulista",
        numero: "1000",
        bairro: "Bela Vista",
      },
    },
    servico: {
      codigoMunicipioPrestacao: "3550308",
      cTribNac: "170201",
      descricao: "Serviços contábeis - competência 11/2026",
    },
    valores: { servicoCentavos: 20058, tribIssqn: 1, tpRetIssqn: 1, percentualTributosSN: 6 },
  };
}

export function dadosProcuracao(): DadosDps {
  const d = dadosEscritorio();
  d.prestador = { cnpj: "12345678000195", opSimpNac: 3, regApTribSN: 1, regEspTrib: 0 };
  d.servico = { ...d.servico, cTribNac: "070101", cNBS: "114031000", descricao: "Projeto de arquitetura" };
  return d;
}
