import type { InputHTMLAttributes } from "react";

import { CheckCircleIcon } from "@solar-icons/react/bold";
import { CircleIcon } from "@solar-icons/react/linear";

import { cx } from "@/lib/cx";

import styles from "./radio.module.css";

type RadioProps = Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "type"> & {
  /** 피그마 색: 기본=primary, 위험=danger(신고 시트) */
  tone?: "primary" | "danger";
  className?: string;
};

/**
 * 피그마 디자인 시스템 > 4. 선택 > 라디오. 하나만 고르는 선택. 보통 OptionItem 안에서 쓴다.
 * 모양은 Solar 아이콘으로 그린다: 선택 안 됨=빈 원(circle), 선택=체크가 든 원(check-circle).
 */
export function Radio({ tone = "primary", className, ...inputProps }: RadioProps) {
  return (
    <span className={cx(styles.box, className)} data-tone={tone}>
      <input type="radio" className={styles.input} {...inputProps} />
      <CircleIcon className={styles.icon} aria-hidden="true" />
      <CheckCircleIcon className={cx(styles.icon, styles.check)} aria-hidden="true" />
    </span>
  );
}
