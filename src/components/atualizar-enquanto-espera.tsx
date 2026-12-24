"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** De quanto em quanto tempo a tela confere se o cliente já respondeu. */
export const INTERVALO_DA_ESPERA_MS = 30_000;

/** Voltar à aba dispara `visibilitychange` e `focus` juntos: vale um só. */
const FOLGA_MS = 2_000;

/**
 * Relê a página do servidor enquanto ela espera algo que chega de fora — o
 * cliente preenchendo a ficha pelo link. Desenhe só enquanto há espera: ao
 * chegar a resposta, o componente sai da tela e a releitura para.
 *
 * Existe porque tela lida do servidor é uma foto: quem grava é o cliente, em
 * outro aparelho e sem sessão, e nada avisa a tela da equipe. O
 * "Sincronizado" da lateral é do espelho, que não alcança estas telas. Em
 * 24/dez a ficha estava no banco e o perfil dizia "Aguardando o cliente".
 *
 * Não relê com a aba escondida; sem internet, porque trocaria a página pela
 * de offline; nem com diálogo aberto, para não mexer no formulário no meio.
 */
export function AtualizarEnquantoEspera() {
  const router = useRouter();

  useEffect(() => {
    let ultima = -Infinity;

    const reler = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const agora = Date.now();
      if (agora - ultima < FOLGA_MS) return;
      ultima = agora;
      router.refresh();
    };

    const relogio = setInterval(reler, INTERVALO_DA_ESPERA_MS);
    document.addEventListener("visibilitychange", reler);
    window.addEventListener("focus", reler);
    return () => {
      clearInterval(relogio);
      document.removeEventListener("visibilitychange", reler);
      window.removeEventListener("focus", reler);
    };
  }, [router]);

  return null;
}
