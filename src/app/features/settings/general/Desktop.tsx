import React, { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Box, Button, Switch, Text } from 'folds';
import { SequenceCard } from '../../../components/sequence-card';
import { SettingTile } from '../../../components/setting-tile';
import { SequenceCardStyle } from '../styles.css';

type DownloadDirSettings = {
  directory?: string;
  default?: string;
};

export function Desktop() {
  const [quitOnClose, setQuitOnClose] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string>();

  const [downloadSettings, setDownloadSettings] = useState<DownloadDirSettings>();
  const [downloadBusy, setDownloadBusy] = useState(true);
  const [downloadError, setDownloadError] = useState<string>();

  useEffect(() => {
    let disposed = false;
    invoke<boolean>('get_quit_on_close')
      .then((value) => {
        if (!disposed) {
          setQuitOnClose(value);
          setBusy(false);
        }
      })
      .catch(() => {
        if (!disposed) setError('Could not load desktop settings. Reopen settings to try again.');
      });
    return () => {
      disposed = true;
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    invoke<DownloadDirSettings>('get_download_dir')
      .then((settings) => {
        if (!disposed) {
          setDownloadSettings(settings);
          setDownloadBusy(false);
        }
      })
      .catch(() => {
        if (!disposed)
          setDownloadError('Could not load the download folder. Reopen settings to try again.');
      });
    return () => {
      disposed = true;
    };
  }, []);

  const handleChange = (enabled: boolean) => {
    setBusy(true);
    setError(undefined);
    invoke('set_quit_on_close', { enabled })
      .then(() => setQuitOnClose(enabled))
      .catch(() => setError('Could not save desktop settings. Please try again.'))
      .finally(() => setBusy(false));
  };

  const changeDownloadDir = (choose: boolean) => {
    setDownloadBusy(true);
    setDownloadError(undefined);
    const request = choose
      ? invoke<DownloadDirSettings>('choose_download_dir')
      : invoke<DownloadDirSettings>('set_download_dir', { path: null });
    request
      .then((settings) => setDownloadSettings(settings))
      .catch(() => setDownloadError('Could not save the download folder. Please try again.'))
      .finally(() => setDownloadBusy(false));
  };

  let downloadDirLabel = 'System default';
  if (downloadBusy) {
    downloadDirLabel = 'Loading…';
  } else if (downloadSettings?.directory) {
    downloadDirLabel = downloadSettings.directory;
  } else if (downloadSettings?.default) {
    downloadDirLabel = `System default: ${downloadSettings.default}`;
  }

  return (
    <Box direction="Column" gap="100">
      <Text size="L400">Desktop</Text>
      <SequenceCard className={SequenceCardStyle} variant="SurfaceVariant" direction="Column">
        <SettingTile
          title="Quit when closing the window"
          description="Exit Cinny when you close its window. When off, Cinny keeps running in the tray."
          after={
            <Switch variant="Primary" value={quitOnClose} disabled={busy} onChange={handleChange} />
          }
        >
          {error && (
            <Text size="T200" role="alert">
              {error}
            </Text>
          )}
        </SettingTile>
      </SequenceCard>
      <SequenceCard className={SequenceCardStyle} variant="SurfaceVariant" direction="Column">
        <SettingTile
          title="Download folder"
          description="Save files you download to this folder instead of your system's Downloads folder."
          after={
            <Box direction="Column" gap="100">
              <Button
                size="300"
                radii="300"
                disabled={downloadBusy}
                onClick={() => changeDownloadDir(true)}
              >
                <Text size="B300">Choose folder…</Text>
              </Button>
              {downloadSettings?.directory && (
                <Button
                  size="300"
                  radii="300"
                  disabled={downloadBusy}
                  onClick={() => changeDownloadDir(false)}
                >
                  <Text size="B300">Use system default</Text>
                </Button>
              )}
            </Box>
          }
        >
          <Text size="T200" priority="300">
            {downloadDirLabel}
          </Text>
          {downloadError && (
            <Text size="T200" role="alert">
              {downloadError}
            </Text>
          )}
        </SettingTile>
      </SequenceCard>
    </Box>
  );
}
