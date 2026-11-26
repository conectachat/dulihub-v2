"use client";

/**
 * O editor do contrato (Plate). Carregado só no navegador, por
 * `editor-do-contrato.tsx` (`next/dynamic`, sem SSR) — como as Observações.
 *
 * Três modos:
 * - `modelo`: o modelo da organização. Além da barra de texto, insere campos
 *   e blocos (os marcadores que a montagem troca pelas peças) e importa um
 *   Word, substituindo o texto inteiro depois de confirmar;
 * - `texto` e `versao`: o contrato já montado de um cliente. Só a barra de
 *   texto; as peças calculadas aparecem com fundo, para a equipe ver o que o
 *   sistema escreveu.
 */
import * as React from "react";

import { importDocx } from "@platejs/docx-io";
import {
  BoldIcon,
  FileUp,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  ItalicIcon,
  PilcrowIcon,
  UnderlineIcon,
} from "lucide-react";
import { KEYS, type Descendant, type Value } from "platejs";
import { Plate, useEditorRef, useEditorSelector, usePlateEditor } from "platejs/react";
import { useFilePicker } from "use-file-picker";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Editor, EditorContainer } from "@/components/ui/editor";
import { FixedToolbar } from "@/components/ui/fixed-toolbar";
import { AlignToolbarButton } from "@/components/ui/align-toolbar-button";
import { BulletedListToolbarButton, NumberedListToolbarButton } from "@/components/ui/list-toolbar-button";
import { MarkToolbarButton } from "@/components/ui/mark-toolbar-button";
import { ToolbarButton, ToolbarGroup } from "@/components/ui/toolbar";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  BLOCOS_DO_CONTRATO,
  CAMPOS_DO_CONTRATO,
  ROTULO_DO_BLOCO,
  ROTULO_DO_CAMPO,
  type CorpoDoContrato,
} from "@/lib/contrato/nos";

import { normalizarDesconhecidos } from "./contrato-base-kit";
import { ContratoKit } from "./contrato-kit";
import { inserirBloco, inserirCampo } from "./transformacoes";

export type ModoDoEditor = "modelo" | "texto" | "versao";

const TITULOS = [
  { tipo: KEYS.p, rotulo: "Texto", icone: <PilcrowIcon /> },
  { tipo: "h1", rotulo: "Título 1", icone: <Heading1Icon /> },
  { tipo: "h2", rotulo: "Título 2", icone: <Heading2Icon /> },
  { tipo: "h3", rotulo: "Título 3", icone: <Heading3Icon /> },
];

function BotaoDeTitulo({ tipo, rotulo, icone }: (typeof TITULOS)[number]) {
  const editor = useEditorRef();
  const ativo = useEditorSelector((e) => e.api.block()?.[0].type === tipo, [tipo]);
  return (
    <ToolbarButton
      tooltip={rotulo}
      pressed={ativo}
      onClick={() => {
        editor.tf.toggleBlock(tipo);
        editor.tf.focus();
      }}
    >
      {icone}
    </ToolbarButton>
  );
}

function InserirCampo() {
  const editor = useEditorRef();
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <ToolbarButton tooltip="Inserir um campo da ficha" isDropdown>
          Inserir campo
        </ToolbarButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
        {CAMPOS_DO_CONTRATO.map((campo) => (
          <DropdownMenuItem
            key={campo}
            onSelect={() => {
              inserirCampo(editor, campo);
              editor.tf.focus();
            }}
          >
            {ROTULO_DO_CAMPO[campo]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function InserirBloco() {
  const editor = useEditorRef();
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <ToolbarButton tooltip="Inserir um bloco calculado" isDropdown>
          Inserir bloco
        </ToolbarButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {BLOCOS_DO_CONTRATO.map((bloco) => (
          <DropdownMenuItem
            key={bloco}
            onSelect={() => {
              inserirBloco(editor, bloco);
              editor.tf.focus();
            }}
          >
            {ROTULO_DO_BLOCO[bloco]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ImportarDoWord() {
  const editor = useEditorRef();
  const [confirmando, setConfirmando] = React.useState(false);
  const [erro, setErro] = React.useState<string | null>(null);

  const { openFilePicker } = useFilePicker({
    accept: [".docx"],
    multiple: false,
    onFilesSelected: async ({ plainFiles }) => {
      const arquivo = plainFiles?.[0] as File | undefined;
      if (!arquivo) return;
      try {
        const { nodes } = await importDocx(editor, await arquivo.arrayBuffer());
        const corpo = normalizarDesconhecidos(editor, nodes as Descendant[]);
        editor.tf.setValue(corpo.length > 0 ? (corpo as Value) : [{ type: KEYS.p, children: [{ text: "" }] }]);
        setErro(null);
      } catch (e) {
        console.error("Contrato: não importou o Word", e);
        setErro("Não foi possível ler este arquivo do Word.");
      }
    },
  });

  return (
    <>
      <ToolbarButton tooltip="Substituir o modelo por um arquivo do Word" onClick={() => setConfirmando(true)}>
        <FileUp />
        <span className="ml-1">Importar do Word</span>
      </ToolbarButton>
      {erro && <span className="self-center px-2 text-xs text-destructive">{erro}</span>}
      <Dialog open={confirmando} onOpenChange={setConfirmando}>
        <DialogContent className="rounded-3xl">
          <DialogHeader>
            <DialogTitle>Importar do Word</DialogTitle>
            <DialogDescription>
              O texto inteiro do modelo, com os campos e blocos já inseridos, é trocado pelo do
              arquivo. Os campos e blocos precisam ser inseridos de novo depois.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" className="rounded-xl" onClick={() => setConfirmando(false)}>
              Cancelar
            </Button>
            <Button
              className="rounded-xl"
              onClick={() => {
                setConfirmando(false);
                openFilePicker();
              }}
            >
              Escolher arquivo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function BarraDoContrato({ modo }: { modo: ModoDoEditor }) {
  return (
    <FixedToolbar className="flex-wrap justify-start rounded-t-3xl">
      <ToolbarGroup>
        <MarkToolbarButton nodeType={KEYS.bold} tooltip="Negrito (⌘+B)">
          <BoldIcon />
        </MarkToolbarButton>
        <MarkToolbarButton nodeType={KEYS.italic} tooltip="Itálico (⌘+I)">
          <ItalicIcon />
        </MarkToolbarButton>
        <MarkToolbarButton nodeType={KEYS.underline} tooltip="Sublinhado (⌘+U)">
          <UnderlineIcon />
        </MarkToolbarButton>
      </ToolbarGroup>
      <ToolbarGroup>
        {TITULOS.map((t) => (
          <BotaoDeTitulo key={t.tipo} {...t} />
        ))}
      </ToolbarGroup>
      <ToolbarGroup>
        <BulletedListToolbarButton />
        <NumberedListToolbarButton />
        <AlignToolbarButton />
      </ToolbarGroup>
      {modo === "modelo" && (
        <ToolbarGroup>
          <InserirCampo />
          <InserirBloco />
          <ImportarDoWord />
        </ToolbarGroup>
      )}
    </FixedToolbar>
  );
}

export default function EditorDoContratoPlate({
  valorInicial,
  aoMudar,
  modo,
}: {
  valorInicial: CorpoDoContrato;
  aoMudar: (v: CorpoDoContrato) => void;
  modo: ModoDoEditor;
}) {
  const editor = usePlateEditor({
    plugins: ContratoKit,
    value: structuredClone(valorInicial) as Value,
  });

  return (
    <TooltipProvider>
      <Plate editor={editor} onValueChange={({ value }) => aoMudar(value as CorpoDoContrato)}>
        <EditorContainer className="rounded-3xl border-border bg-card">
          <BarraDoContrato modo={modo} />
          <Editor variant="none" className="min-h-[50vh] px-6 py-6 text-sm sm:px-10" />
        </EditorContainer>
      </Plate>
    </TooltipProvider>
  );
}
