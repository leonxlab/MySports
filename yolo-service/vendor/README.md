# Badminton model source

`Yolo-and-TrackNet-Badminton-Analysis-main/` is the locally supplied project source. Its
YOLO11 badminton checkpoint is mounted read-only by `docker-compose.yml`; the service
loads it through Ultralytics and does not import the reference project's video/demo UI.

The original `results/` and `runs/` are retained locally but ignored by Git. Model weight
files (`*.pt`) are also excluded from Git by the repository-wide model policy.
