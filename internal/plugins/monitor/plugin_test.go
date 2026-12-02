package monitor

import (
	"strings"
	"testing"
)

func TestCollectDiskMounts_DockerSameDiskDeduplicated(t *testing.T) {
	mountInfo := strings.Join([]string{
		`5283 5205 0:126 / / rw,relatime - overlay overlay rw,lowerdir=/var/lib/containerd/fs,upperdir=/var/lib/containerd/upper`,
		`5292 5283 252:0 /root/projects/Orbit/data-test /app/data rw,relatime - ext4 /dev/mapper/ubuntu--vg-ubuntu--lv rw`,
		`5293 5283 252:0 /usr/lib/os-release /usr/lib/os-release ro,relatime - ext4 /dev/mapper/ubuntu--vg-ubuntu--lv rw`,
		`5294 5283 252:0 /var/lib/docker/containers/abc/resolv.conf /etc/resolv.conf rw,relatime - ext4 /dev/mapper/ubuntu--vg-ubuntu--lv rw`,
		`5295 5283 252:0 /var/lib/docker/containers/abc/hostname /etc/hostname rw,relatime - ext4 /dev/mapper/ubuntu--vg-ubuntu--lv rw`,
		`5296 5283 252:0 /var/lib/docker/containers/abc/hosts /etc/hosts rw,relatime - ext4 /dev/mapper/ubuntu--vg-ubuntu--lv rw`,
	}, "\n")

	entries := parseMountInfo(strings.NewReader(mountInfo))
	isDir := func(p string) bool {
		return p == "/" || p == "/app/data"
	}
	statFn := func(p string) (fsStats, bool) {
		switch p {
		case "/":
			return fsStats{
				fsid:   "{[1715994002 855680040]}",
				hasID:  true,
				bsize:  4096,
				blocks: 25139470,
				bfree:  6170304,
				bavail: 4881754,
				files:  6422528,
				ffree:  5155463,
				total:  25139470 * 4096,
				used:   (25139470 - 4881754) * 4096,
			}, true
		case "/app/data":
			return fsStats{
				fsid:   "{[709353278 888519515]}",
				hasID:  true,
				bsize:  4096,
				blocks: 25139470,
				bfree:  6170300, // slight concurrent write delta
				bavail: 4881750,
				files:  6422528,
				ffree:  5155460,
				total:  25139470 * 4096,
				used:   (25139470 - 4881750) * 4096,
			}, true
		default:
			return fsStats{}, false
		}
	}

	got := collectDiskMounts(entries, isDir, statFn, "/app/data")
	if len(got) != 1 {
		t.Fatalf("expected 1 deduplicated mount, got %d: %+v", len(got), got)
	}
	if got[0].Mount != "/" {
		t.Fatalf("expected canonical mount '/', got %q", got[0].Mount)
	}
	if got[0].Device != "/dev/mapper/ubuntu--vg-ubuntu--lv" {
		t.Fatalf("expected real host device preserved on '/', got %q", got[0].Device)
	}
}

func TestCollectDiskMounts_DockerMultipleBindMountsOfExtraDisk(t *testing.T) {
	mountInfo := strings.Join([]string{
		`5283 5205 0:126 / / rw,relatime - overlay overlay rw`,
		`5292 5283 8:17 /orbit-data /app/data rw,relatime - ext4 /dev/sdb1 rw`,
		`5293 5283 8:17 / /mnt/storage ro,relatime - ext4 /dev/sdb1 ro`,
		`5294 5283 8:17 /media /mnt/storage/media ro,relatime - ext4 /dev/sdb1 ro`,
		`5295 5283 8:33 / /mnt/backup ro,relatime - ext4 /dev/sdc1 ro`,
	}, "\n")

	entries := parseMountInfo(strings.NewReader(mountInfo))
	isDir := func(string) bool { return true }
	statFn := func(p string) (fsStats, bool) {
		switch p {
		case "/":
			return fsStats{
				fsid: "{[1 1]}", hasID: true,
				bsize: 4096, blocks: 60000000, bfree: 20000000, bavail: 18000000,
				files: 15000000, ffree: 12000000,
				total: 60000000 * 4096, used: 42000000 * 4096,
			}, true
		case "/app/data", "/mnt/storage", "/mnt/storage/media":
			return fsStats{
				fsid: "{[2 2]}", hasID: true,
				bsize: 4096, blocks: 500000000, bfree: 200000000, bavail: 200000000,
				files: 125000000, ffree: 120000000,
				total: 500000000 * 4096, used: 300000000 * 4096,
			}, true
		case "/mnt/backup":
			// Identical size to /mnt/storage, but distinct block device (8:33) and fsid!
			return fsStats{
				fsid: "{[3 3]}", hasID: true,
				bsize: 4096, blocks: 500000000, bfree: 200000000, bavail: 200000000,
				files: 125000000, ffree: 120000000,
				total: 500000000 * 4096, used: 300000000 * 4096,
			}, true
		default:
			return fsStats{}, false
		}
	}

	got := collectDiskMounts(entries, isDir, statFn, "/app/data")
	if len(got) != 3 {
		t.Fatalf("expected 3 distinct disks (/, /mnt/backup, /mnt/storage), got %d: %+v", len(got), got)
	}
	if got[0].Mount != "/" || got[1].Mount != "/mnt/backup" || got[2].Mount != "/mnt/storage" {
		t.Fatalf("unexpected mounts order/selection: %+v", got)
	}
}
