import type { Metadata } from "next";

import { PageTransition } from "@/components/PageTransition/PageTransition";
import { TERMS_OF_SERVICE } from "@/lib/legal/terms-of-service";

import { LegalPageContainer } from "../_components/LegalPageContainer/LegalPageContainer";

export const metadata: Metadata = {
  title: TERMS_OF_SERVICE.title,
  description: "REMAKE 이용약관",
};

/** 이용약관 공개 페이지. 구글 로그인 동의 화면 주소 */
export default function TermsOfServicePage() {
  return (
    <PageTransition>
      <LegalPageContainer document={TERMS_OF_SERVICE} />
    </PageTransition>
  );
}
