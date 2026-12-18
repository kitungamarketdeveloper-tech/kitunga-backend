import type { PaymentRequest } from '../payment.provider';
import type { ProviderResult } from '../payment.policy';

/**
 * Noms d'adaptateurs commerciaux reconnus par l'environnement.
 * Ils restent refusés au démarrage (`validateEnvironment`) tant qu'aucun
 * adaptateur homologué n'est branché. Ce fichier ne fournit aucune
 * implémentation, aucun client HTTP et aucune signature de constructeur.
 */
export type CommercialPaymentProviderName = 'cinetpay' | 'flexpaie';

/**
 * Notification native telle que reçue du reverse proxy : corps brut et
 * en-têtes. Le schéma, les champs de signature et l'algorithme sont ceux
 * du prestataire ; ils ne sont pas spécifiés ici et ne doivent pas être
 * inventés. L'enveloppe HMAC locale `{eventId,paymentId,timestamp}` n'est
 * pas un substitut.
 */
export type NativePaymentNotification = {
  headers: Record<string, string | string[] | undefined>;
  rawBody: Buffer | string;
};

/**
 * Contrat à remplir pour un PSP commercial (CinetPay ou FlexPaie).
 *
 * - `start` : initiation authentifiée, protocole natif du prestataire,
 *   identifiant d'idempotence marchand = `input.id`.
 * - `check` : interrogation authentifiée du statut ; SUCCESS/FAILED uniquement
 *   après concordance identité / référence / devise / montant.
 * - `verifyNotification` : validation de la notification native (signature,
 *   horloge, identité marchand). Une notification acceptée déclenche `check` ;
 *   elle ne contient pas et ne doit pas imposer un statut de paiement.
 *
 * Aucune classe concrète n'est exportée. Le mock local et les doubles de
 * test restent dans `ConfiguredPaymentProvider` / les tests CI.
 */
export interface NativePaymentProvider {
  readonly name: CommercialPaymentProviderName;
  readonly enabled: boolean;
  start(input: PaymentRequest): Promise<{ providerReference?: string }>;
  check(paymentId: string, providerReference: string | null): Promise<ProviderResult>;
  verifyNotification(notification: NativePaymentNotification): boolean;
}

export type { PaymentRequest, ProviderResult };
