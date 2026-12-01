-- 0012_nfse.sql — emissão de NFS-e pela API nacional (design 2026-12-01-nfse-design.md).
-- Colunas fiscais em escritorio e clientes, perfis de atividade, tomadores, numeração de DPS,
-- notas, permissões nfse.*, RLS e bucket privado "nfse" (certificado A1 cifrado).

-- ---------------------------------------------------------------------------
-- Escritório
-- ---------------------------------------------------------------------------
alter table public.escritorio
  add column nfse_ambiente text not null default 'homologacao' check (nfse_ambiente in ('homologacao', 'producao')),
  add column regime text default 'simples_nacional' check (regime in ('mei', 'simples_nacional', 'lucro_presumido', 'lucro_real')),
  add column codigo_municipio_ibge text not null default '3550308' check (codigo_municipio_ibge ~ '^[0-9]{7}$'),
  add column serie_dps text not null default '1' check (serie_dps ~ '^[0-9]{1,5}$'),
  add column simples_anexo text check (simples_anexo in ('I', 'II', 'III', 'IV', 'V')),
  add column simples_faixa int check (simples_faixa between 1 and 6),
  add column reg_ap_trib_sn int not null default 1 check (reg_ap_trib_sn between 1 and 3),
  add column nfse_cert_path text,
  add column nfse_cert_senha_cifrada text,
  add column nfse_cert_titular text,
  add column nfse_cert_cnpj text,
  add column nfse_cert_validade timestamptz;

-- ---------------------------------------------------------------------------
-- Clientes (prestadores de notas pedidas)
-- ---------------------------------------------------------------------------
alter table public.clientes
  add column codigo_municipio_ibge text check (codigo_municipio_ibge ~ '^[0-9]{7}$'),
  add column nfse_habilitado boolean not null default false,
  add column serie_dps text not null default '1' check (serie_dps ~ '^[0-9]{1,5}$'),
  add column simples_anexo text check (simples_anexo in ('I', 'II', 'III', 'IV', 'V')),
  add column simples_faixa int check (simples_faixa between 1 and 6),
  add column reg_ap_trib_sn int not null default 1 check (reg_ap_trib_sn between 1 and 3);

-- ---------------------------------------------------------------------------
-- Perfis de atividade (cliente_id nulo = escritório)
-- ---------------------------------------------------------------------------
create table public.perfis_atividade (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid references public.clientes (id) on delete cascade,
  nome text not null,
  c_trib_nac text not null check (c_trib_nac ~ '^[0-9]{6}$'),
  c_trib_mun text check (c_trib_mun ~ '^[0-9]{3}$'),
  c_nbs text check (c_nbs ~ '^[0-9]{9}$'),
  descricao_padrao text not null,
  trib_issqn int not null default 1 check (trib_issqn between 1 and 4),
  tp_ret_issqn int not null default 1 check (tp_ret_issqn between 1 and 3),
  aliquota_iss numeric check (aliquota_iss >= 0 and aliquota_iss < 10),
  favorito boolean not null default false,
  padrao boolean not null default false,
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid(),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid default auth.uid(),
  check (not padrao or favorito)
);
create index perfis_atividade_cliente_id_idx on public.perfis_atividade (cliente_id);
create unique index perfis_atividade_um_padrao_idx on public.perfis_atividade (
  coalesce(cliente_id, '00000000-0000-0000-0000-000000000000'::uuid)
) where padrao and ativo;

-- ---------------------------------------------------------------------------
-- Agenda de tomadores por cliente prestador
-- ---------------------------------------------------------------------------
create table public.nfse_tomadores (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  documento text not null check (documento ~ '^([0-9]{11}|[0-9]{14})$'),
  nome text not null,
  inscricao_municipal text,
  email text,
  cep text,
  codigo_municipio_ibge text check (codigo_municipio_ibge ~ '^[0-9]{7}$'),
  logradouro text,
  numero text,
  complemento text,
  bairro text,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid(),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid default auth.uid(),
  unique (cliente_id, documento)
);

-- ---------------------------------------------------------------------------
-- Numeração de DPS por prestador/ambiente/série
-- ---------------------------------------------------------------------------
create table public.nfse_numeracao (
  prestador_chave text not null,
  ambiente text not null check (ambiente in ('homologacao', 'producao')),
  serie text not null,
  ultimo bigint not null default 0,
  id uuid not null default gen_random_uuid() unique,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid(),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid default auth.uid(),
  primary key (prestador_chave, ambiente, serie)
);

-- ---------------------------------------------------------------------------
-- Notas
-- ---------------------------------------------------------------------------
create table public.nfse_notas (
  id uuid primary key default gen_random_uuid(),
  ambiente text not null check (ambiente in ('homologacao', 'producao')),
  origem text not null default 'pedido' check (origem in ('pedido', 'faturamento')),
  prestador_cliente_id uuid references public.clientes (id) on delete restrict,
  tomador_cliente_id uuid references public.clientes (id) on delete restrict,
  tomador_id uuid references public.nfse_tomadores (id) on delete restrict,
  perfil_atividade_id uuid references public.perfis_atividade (id) on delete set null,
  serie text,
  n_dps bigint,
  id_dps text,
  competencia text not null check (competencia ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  valor_servico bigint not null check (valor_servico > 0),
  dados jsonb not null,
  situacao text not null default 'rascunho'
    check (situacao in ('rascunho', 'enviando', 'autorizada', 'rejeitada', 'pendente_verificacao', 'cancelada')),
  chave_acesso text unique,
  autorizada_em timestamptz,
  erros jsonb,
  dps_xml text,
  nfse_xml text,
  cancelada_em timestamptz,
  cancelamento_via text check (cancelamento_via in ('api', 'portal')),
  cancelamento_motivo text,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid(),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid default auth.uid(),
  unique (ambiente, id_dps)
);
create index nfse_notas_prestador_idx on public.nfse_notas (prestador_cliente_id);
create index nfse_notas_tomador_cliente_idx on public.nfse_notas (tomador_cliente_id);
create index nfse_notas_tomador_idx on public.nfse_notas (tomador_id);
create index nfse_notas_perfil_idx on public.nfse_notas (perfil_atividade_id);
create index nfse_notas_situacao_idx on public.nfse_notas (situacao, criado_em desc);

-- Trigger de auditoria de linha nas novas tabelas
do $$
declare t text;
begin
  foreach t in array array['perfis_atividade', 'nfse_tomadores', 'nfse_numeracao', 'nfse_notas'] loop
    execute format(
      'create trigger tg_atualizado before update on public.%I
         for each row execute function private.tg_atualizado()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Permissões
-- ---------------------------------------------------------------------------
insert into public.permissoes (papel, acao)
select 'administrador', a from unnest(array['nfse.emitir', 'nfse.cancelar', 'nfse.configurar']) as a
union all
select 'colaborador', 'nfse.emitir'
on conflict (papel, acao) do nothing;

-- ---------------------------------------------------------------------------
-- Próximo número de DPS (atômico)
-- ---------------------------------------------------------------------------
create or replace function public.nfse_proximo_numero(p_prestador text, p_ambiente text, p_serie text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare v bigint;
begin
  if not private.tem_permissao('nfse.emitir') then
    raise exception 'Sem permissão para emitir NFS-e.' using errcode = '42501';
  end if;
  insert into public.nfse_numeracao as n (prestador_chave, ambiente, serie, ultimo)
  values (p_prestador, p_ambiente, p_serie, 1)
  on conflict (prestador_chave, ambiente, serie) do update set ultimo = n.ultimo + 1
  returning ultimo into v;
  return v;
end;
$$;
revoke all on function public.nfse_proximo_numero(text, text, text) from public, anon;
grant execute on function public.nfse_proximo_numero(text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.perfis_atividade enable row level security;
alter table public.nfse_tomadores enable row level security;
alter table public.nfse_numeracao enable row level security;
alter table public.nfse_notas enable row level security;
revoke all on public.perfis_atividade, public.nfse_tomadores, public.nfse_numeracao, public.nfse_notas from anon;
grant select, insert, update on public.perfis_atividade, public.nfse_tomadores, public.nfse_notas to authenticated;
grant select on public.nfse_numeracao to authenticated;
grant delete on public.nfse_tomadores to authenticated;

create policy perfis_atividade_select on public.perfis_atividade for select to authenticated
  using ((select private.usuario_ativo()));
create policy perfis_atividade_insert on public.perfis_atividade for insert to authenticated
  with check (case when cliente_id is null then (select private.tem_permissao('nfse.configurar'))
                   else (select private.tem_permissao('nfse.emitir')) end);
create policy perfis_atividade_update on public.perfis_atividade for update to authenticated
  using (case when cliente_id is null then (select private.tem_permissao('nfse.configurar'))
              else (select private.tem_permissao('nfse.emitir')) end)
  with check (case when cliente_id is null then (select private.tem_permissao('nfse.configurar'))
                   else (select private.tem_permissao('nfse.emitir')) end);

create policy nfse_tomadores_select on public.nfse_tomadores for select to authenticated
  using ((select private.usuario_ativo()));
create policy nfse_tomadores_insert on public.nfse_tomadores for insert to authenticated
  with check ((select private.tem_permissao('nfse.emitir')));
create policy nfse_tomadores_update on public.nfse_tomadores for update to authenticated
  using ((select private.tem_permissao('nfse.emitir'))) with check ((select private.tem_permissao('nfse.emitir')));
create policy nfse_tomadores_delete on public.nfse_tomadores for delete to authenticated
  using ((select private.tem_permissao('nfse.emitir')));

create policy nfse_numeracao_select on public.nfse_numeracao for select to authenticated
  using ((select private.usuario_ativo()));

create policy nfse_notas_select on public.nfse_notas for select to authenticated
  using ((select private.usuario_ativo()));
create policy nfse_notas_insert on public.nfse_notas for insert to authenticated
  with check ((select private.tem_permissao('nfse.emitir')));
create policy nfse_notas_update on public.nfse_notas for update to authenticated
  using ((select private.tem_permissao('nfse.emitir'))) with check ((select private.tem_permissao('nfse.emitir')));

-- ---------------------------------------------------------------------------
-- Bucket privado do certificado (o servidor lê com a service role)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('nfse', 'nfse', false)
on conflict (id) do update set public = false;

create policy nfse_objetos_select on storage.objects for select to authenticated
  using (bucket_id = 'nfse' and (select private.tem_permissao('nfse.configurar')));
create policy nfse_objetos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'nfse' and (select private.tem_permissao('nfse.configurar')));
create policy nfse_objetos_update on storage.objects for update to authenticated
  using (bucket_id = 'nfse' and (select private.tem_permissao('nfse.configurar')))
  with check (bucket_id = 'nfse' and (select private.tem_permissao('nfse.configurar')));
create policy nfse_objetos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'nfse' and (select private.tem_permissao('nfse.configurar')));
