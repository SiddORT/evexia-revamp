import { useEffect, useMemo, useState } from 'react';
import { useAdminPreferences } from '../components/admin/adminPreferences.js';
import { displayPreferences } from '../services/datePresentation.js';
import { renderPOInvoicePages } from '../services/poInvoiceRender.js';
import { renderPRReceiptPages } from '../services/prReceiptRender.js';
import { loadPRTemplatePreference, subscribePRTemplatePreference } from '../services/prReceiptTemplates.js';
import { renderArchivedDocument } from '../services/savedProcurementDocuments.js';

function readPRTemplateId() {
  try { return loadPRTemplatePreference(); }
  catch { return null; }
}

// Keep canonical models unchanged. Both accessible text and downloaded pages use
// this same immutable presentation snapshot, including during async PDF work.
export default function useDocumentPresentation(document, type) {
  const preferences = useAdminPreferences();
  const followsPRSettings = type === 'pr' && (document.archived ? Boolean(document.current) : !document.model?.isSample);
  const [prTemplateId, setPRTemplateId] = useState(() => (followsPRSettings ? readPRTemplateId() : null));

  useEffect(() => {
    if (!followsPRSettings) return undefined;
    const unsubscribe = subscribePRTemplatePreference((state) => {
      setPRTemplateId(state.error ? null : state.id);
    });
    setPRTemplateId(readPRTemplateId());
    return unsubscribe;
  }, [followsPRSettings]);

  return useMemo(() => {
    if (document.archived) {
      if (!followsPRSettings) return document;
      const targetTemplateId = prTemplateId ?? (document.savedTemplateId ?? document.templateId);
      if (targetTemplateId === document.templateId) return document;
      return renderArchivedDocument(document, 'pr');
    }
    if (!document.model) return document;
    const presentation = displayPreferences(preferences);
    const templateId = followsPRSettings && prTemplateId ? prTemplateId : document.templateId;
    return {
      ...document, templateId, presentation,
      pages: (type === 'pr' ? renderPRReceiptPages : renderPOInvoicePages)(document.model, templateId, presentation),
    };
  }, [document, type, preferences, followsPRSettings, prTemplateId]);
}
