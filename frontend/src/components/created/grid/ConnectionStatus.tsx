import styles from './ConnectionStatus.module.css';

export interface ConnectionStatusProps {
  status: 'connecting' | 'connected' | 'disconnected';
}

export function ConnectionStatus({ status }: ConnectionStatusProps) {
  let label = 'Offline';
  let dotClass = styles.dotOffline;

  if (status === 'connected') {
    label = 'Live';
    dotClass = styles.dotLive;
  } else if (status === 'connecting') {
    label = 'Reconnecting...';
    dotClass = styles.dotConnecting;
  }

  return (
    <div className={styles.container}>
      <div className={`${styles.dot} ${dotClass}`} />
      <span className={styles.label}>{label}</span>
    </div>
  );
}
