import LegalDocumentBody from '../features/legal/LegalDocumentBody'
import { termsDocument } from '../features/legal/legalDocuments'
import { LegalFrame } from './LegalArea'

/** A-08 이용약관 */
export default function TermsRoute() {
  return (
    <LegalFrame title={termsDocument.title}>
      <LegalDocumentBody document={termsDocument} />
    </LegalFrame>
  )
}
