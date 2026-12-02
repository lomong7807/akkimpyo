import { effectiveDateText, type LegalDocument } from './legalDocuments'
import styles from './LegalDocumentBody.module.css'

/**
 * 문서의 시행일(A-08 (2), A-09 (2))과 전문(3). 제목과 "뒤로"는 화면의 틀이 둔다.
 * 조 제목은 화면 이름(h1) 아래 h2다. 가입(A-03)의 시트처럼 문서 이름이 h2인 곳에서는 `headingLevel={3}`이다.
 */
export default function LegalDocumentBody({
  document,
  headingLevel = 2,
}: {
  document: LegalDocument
  headingLevel?: 2 | 3
}) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  return (
    <article className={styles.document}>
      <p className={styles.date}>{effectiveDateText(document.version)}</p>
      {document.sections.map((section, index) => (
        <section key={section.heading ?? index} className={styles.section}>
          {section.heading && <Heading className={styles.heading}>{section.heading}</Heading>}
          {section.body.map((block, blockIndex) =>
            typeof block === 'string' ? (
              <p key={blockIndex} className={styles.text}>
                {block}
              </p>
            ) : (
              <ul key={blockIndex} className={`${styles.text} ${styles.list}`}>
                {block.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            ),
          )}
        </section>
      ))}
    </article>
  )
}
