# Backups: the same PostgreSQL image as the server (pg_dump, a throw-away server for the restore test,
# and gpg for the encryption), plus rclone for the copy to an outside storage.
FROM postgres:16
COPY --from=rclone/rclone:1 /usr/local/bin/rclone /usr/local/bin/rclone
COPY backup.sh /usr/local/bin/backup.sh
RUN chmod 755 /usr/local/bin/backup.sh && gpg --version >/dev/null && rclone version >/dev/null
# rclone is configured by RCLONE_CONFIG_* variables only.
ENV RCLONE_CONFIG=/dev/null
ENTRYPOINT ["/usr/local/bin/backup.sh"]
CMD ["schedule"]
