import LegalDocumentBody from '../features/legal/LegalDocumentBody'
import { privacyDocument } from '../features/legal/legalDocuments'
import { LegalFrame } from './LegalArea'

/** A-09 개인정보 처리방침 */
export default function PrivacyRoute() {
  return (
    <LegalFrame title={privacyDocument.title}>
      <LegalDocumentBody document={privacyDocument} />
    </LegalFrame>
  )
}
