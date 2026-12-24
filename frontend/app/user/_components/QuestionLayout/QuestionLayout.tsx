import type { ReactNode } from "react";

import { BottomBar } from "@/components/BottomBar/BottomBar";
import { SubHeader } from "@/components/SubHeader/SubHeader";

import styles from "./questionLayout.module.css";

type QuestionLayoutProps = {
  /** 화면 질문(h1). 예: "가구원 수를 알려주세요!" */
  title: string;
  /** 제목 아래 설명(회색). 예: "인증 번호 6자리를 이메일로 전송했습니다" */
  description?: string;
  /**
   * 앱 안에 이전 화면이 없을 때 ←가 갈 상위 화면(SubHeader backHref).
   * 기본값인 냉장고로 가면 온보딩을 건너뛰게 되므로, 쓰는 화면이 꼭 정한다
   */
  backHref: string;
  children: ReactNode;
  /** 화면 아래 고정 버튼 */
  footer: ReactNode;
};

/**
 * 질문 하나를 묻는 화면의 틀: ← 헤더, 질문 제목, 본문, 아래 고정 버튼.
 * 온보딩(p1.1·p1.2), 설정의 가구원 설정(p1.3.1)·알레르기 재료 제외(p1.3.2)·계정 삭제 인증번호(p1.3.3)가 쓴다.
 */
export function QuestionLayout({
  title,
  description,
  backHref,
  children,
  footer,
}: QuestionLayoutProps) {
  return (
    <>
      <SubHeader area={90} backHref={backHref} />
      <main className={styles.main}>
        <h1 className={styles.title}>{title}</h1>
        {description && <p className={styles.description}>{description}</p>}
        {children}
      </main>
      <BottomBar>{footer}</BottomBar>
    </>
  );
}
