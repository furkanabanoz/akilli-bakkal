import { describe, expect, it } from "vitest";
import { parseDetailedQuestion } from "@/lib/smart-assistant/detailed-question";
describe("detailed questions", () => {
  it.each([
    ['"Süt" stok tahmini', {kind:"stock",name:"Süt"}],
    ['"Süt" tedarikçi fiyatları', {kind:"supplier",name:"Süt"}],
    ['"Süt" ürün bu ay analizi', {kind:"product",name:"Süt",period:"month"}],
    ['"İçecek" kategori geçen ay kârı?', {kind:"category",name:"İçecek",period:"previous-month"}],
    ['"Süt" yarın ne olur', {kind:"clarify"}],
    ['ürün kârı', {kind:"clarify"}],
    ['Bugünkü cirom ne kadar?', null],
    ['Süt stoğu kaç gün yeter?', {kind:"stock",name:"Süt"}],
    ['Süt stoğu ne zaman biter?', {kind:"stock",name:"Süt"}],
    ['Süt alış fiyatları?', {kind:"supplier",name:"Süt"}],
    ['Süt ürün bu ay analizi', {kind:"product",name:"Süt",period:"month"}],
    ['İçecek kategori geçen ay kârı?', {kind:"category",name:"İçecek",period:"previous-month"}],
  ])("parses %s", (question, expected) => { expect(parseDetailedQuestion(question as string)).toEqual(expected); });
});
