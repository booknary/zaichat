import type { SourceReference } from "../core/types";
import { answerSentences, type EvidenceProblem } from "./answerClaims";
import type { EvidenceFact } from "./methodEvidence";

/** Flags a narrow set of exclusive-purpose claims, not all uses of 'only'. */
export function methodScopeProblems(
  answer: string,
  sources: SourceReference[],
  facts: EvidenceFact[],
): EvidenceProblem[] {
  return answerSentences(answer)
    .flatMap((sentence) => {
      const text = sentence.replace(/\*|\[src-[\w-]+\]/gu, "");
      const supplementContents =
        /(?:\bSI\b|补充材料|附录)\s*(?:里|中)?\s*(?:放的是|列出(?:了)?|给出(?:了)?|展示(?:了)?|提供(?:了)?|包含(?:了)?|reports?|contains?|shows?)\s*[^。]{1,80}/iu;
      if (
        supplementContents.test(text) &&
        !sources.some(
          (source) =>
            sentence.includes(source.sourceID) &&
            source.snippet &&
            source.field === "fulltext" &&
            (/(?:supplement|supporting information|appendix|补充|附录|\bSI\b)/iu.test(
              source.attachment?.title || "",
            ) ||
              /(?:supplement(?:ary|al)? (?:table|figure|data|information)|supporting information|附表|补充表)/iu.test(
                source.snippet,
              )),
        )
      )
        return [
          {
            code: "unverified-supplement-contents",
            claim: sentence.trim().slice(0, 800),
            message:
              "Cite a relevant passage from the supplementary file, or attribute a specific main-text cross-reference to the main text. Otherwise state that the supplementary contents are unverified.",
          },
        ];
      const exclusive =
        /(?:只|仅)(?:是|用于|用来|提供|服务于)|纯属|不在.{0,8}(?:SI|补充材料|附录)|没有把.{0,35}(?:聚成|分成|模块|比较|分析)|\b(?:only (?:used|serves|provides)|purely (?:for|a)|not in (?:the )?supplement)\b/iu;
      const unsupportedLocation = text
        .split(/[，,；;]/u)
        .some(
          (clause) =>
            /(?:\bSI\b|补充材料|附录)(?:里|中)?(?:并)?(?:没有|未提及|不含|只有|只放)|(?:不在|并未写在)\s*(?:SI|补充材料|附录)|\b(?:absent from|not in) (?:the )?(?:SI|supplement)\b/iu.test(
              clause,
            ) &&
            !/无法确认|不能确认|不能断言|不确定|尚未核实|尚不清楚|是否|cannot (?:confirm|establish)|unknown whether/iu.test(
              clause,
            ),
        );
      if (unsupportedLocation)
        return [
          {
            code: "unverified-supplement-location",
            claim: sentence.trim().slice(0, 800),
            message:
              "State where the cited passage was found. Report the specific supplementary passages or files checked and what remains unread. A main-text hit or file inventory cannot establish absence or exclusive contents in SI.",
          },
        ];
      if (!exclusive.test(text)) return [];
      const scoped =
        /(?:已读|已核查|已检查|当前|返回的).{0,14}(?:片段|段落|图注|证据)|(?:无法|不能|尚未|未能).{0,10}(?:确认|确定|断言)|\b(?:checked|read|returned) (?:passages|captions|evidence)|\bcannot (?:confirm|establish)\b/iu;
      if (scoped.test(text)) return [];
      const direct = facts.some((fact) => {
        if (!fact || typeof fact.quote !== "string" || typeof fact.fact !== "string")
          return false;
        const source = sources.find((entry) => entry.sourceID === fact.sourceID);
        return (
          sentence.includes(fact.sourceID) &&
          sentence.includes(fact.fact) &&
          source?.provenance?.section !== "references" &&
          /\bonly\b|\bsolely\b|仅|只用于/iu.test(fact.quote) &&
          source?.snippet?.includes(fact.quote)
        );
      });
      return direct
        ? []
        : [
            {
              code: "unscoped-method-purpose",
              claim: sentence.trim().slice(0, 800),
              message:
                "A described use does not establish the paper's only use or exclude supplementary analyses. Qualify this claim with the checked passage/caption, or cite an explicit statement of exclusive purpose. A closing caveat cannot repair it.",
            },
          ];
    })
    .slice(0, 8);
}
