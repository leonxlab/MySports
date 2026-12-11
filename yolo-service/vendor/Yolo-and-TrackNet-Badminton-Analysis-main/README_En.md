# 🏸 Yolo and TrackNet Badminton Analysis
A system for analyzing badminton players and shuttlecock trajectories.

<div align="center">
<img width="1423" height="795" alt="first" src="https://github.com/user-attachments/assets/79217515-f977-43d3-b544-2f77b7e095c7" />
</div>

First of all, I would like to express my sincere gratitude to Muhammad Yasin for providing insights and materials. If there are any intellectual property concerns, I will promptly remove the relevant content.

This is a program that utilizes computer vision to achieve field landmark calibration, player recognition, and badminton flight detection.

This project will demonstrate how to identify athletes and badminton, how to map athletes' trajectories on a small map, and provide ideas for reference and floating double lines.

---

## 💡Project Difference

In Muhammad Yasin's project, some sports related issues were mainly addressed, such as who would control which areas of the stadium
How to switch between offense and defense for athletes and make their positioning more precise? This project is in collaboration with Muhammad Yasin
The difference lies in:

- Structure, systematize, and modularize the project. It can achieve local adjustment and tuning without the need for overall testing.
- Added the marking of the center line of the stadium, making the boundary between the upper and lower areas of the stadium more clear, facilitating further judgment in the later stage.
- Added the function of small map mapping to avoid displaying too much information on the main page and causing confusion in the main interface information.

The above results are all obtained by computer vision and are not constrained by the input site type. By completing the set steps, the corresponding calculation results can be presented.

---

## 💥 Forecast Results

Display of operational results.

<div align="center">
 
https://github.com/user-attachments/assets/f1594cd9-818e-4d3e-95a5-a7e67deda595

</div>

---

## 🏗️ Project Structure

The structure of this project is as follows.

```
├─ 羽毛球分析系统（Badminton analysis system）
│
├── MD（存放MD说明文件）
│
├── results/
│   ├── badminton_analysis_output.mp4（运行结果）
│   ├── P1_speed_data.csv（P1的速度，下同）
│   ├── P1_trajectory.csv（P1的轨迹，下同）
│   ├── P2_speed_data.csv
│   └── P2_trajectory.csv
│
├── runs/
│   ├── court_coordinates.npy（球场四角点位）
│   └── court_middles.npy（球场中线点位）
│
├── Track_Model/
│   ├── V2（V2模型）/
│   │   ├── model.py（模型代码）
│   │   ├── tracknet.pt（模型权重）
│   │   └── trackent_infer.py（测试效果）
│   ├── V3（V3模型）/
│   │   ├── model.py
│   │   ├── model_best.pt
│   │   └── trackent_infer.py
│   └── yolo11（yolo11模型）/
│       ├── yolo.py（模型代码和测试）
│       └── best.pt（模型权重）
│
├── videos/
│   └── Video Project.mp4（输入的视频文件）
│
├── Analysis.py（主函数 主启动分析系统）
│
├── Badmintion.py（羽毛球识别函数）
│
├── Map_chandi.py（小地图映射函数）
│
├── Player.py（运动员识别函数）
│
├── Pose.py（运动员身体信息函数）
│
├── SpeedAndDiss.py（运动员速度与距离信息函数）
│
├── court_bg.png（全尺寸场地小地图）
│
├── yolov8n.pt（v8n权重）
│
├── yolov8n-pose.pt（v8n-pose权重）
│
└── yolov8s.pt（v8s权重）
```

---
## 💼 Tools

The current running computer for the project is macOS 14.1.1, with an M2P processor and 16GB of RAM. The development platform is PyCharm 2022.3.2 (Professional Edition)

- Python - Basic Environment.
- OpenCV - Video Processing.
- YOLOv8- Athlete Monitoring.
- YOLOv8 Pose Estimation - Athlete Posture Monitoring.
- TrackNetV2- Badminton Monitoring.
- TrackNetV3- Badminton Monitoring.
- YOLO11 Object Detection - Badminton Monitoring.
- NumPy/Pandas/collections - Data Processing.
- Ultralytics - Model Call.
- Shapley - Position processing and feasible domain partitioning.

---
## ⭐️ Implementation Ideas
### 1.Site calibration（ChanDi.py）
Firstly, we select the first frame of the video as the benchmark for subsequent parameter calibration. Since athletes only move within the required boundaries of the game while running, we expand the range of field calibration and use the entire badminton floor gel as the object to be observed. We select four vertices in order from top left to top right to bottom right to bottom left.And store it in the court_comordination. npy file.

<div align="center">
<img width="479" height="267" alt="标定1" src="https://github.com/user-attachments/assets/a4712197-8a0d-4e96-a0ee-c1c7e5e4c196" />
</div>

The running result will be prompted below it.

```
开始选点，请按顺序点击：
1. 球场左上角
2. 球场右上角
3. 球场右下角
4. 球场左下角
按 ESC 键取消选点

已选第 1 个点：(632, 456)
已选第 2 个点：(1283, 455)
已选第 3 个点：(1455, 994)
已选第 4 个点：(458, 990)
 球场坐标已成功保存到本地：*************/羽毛球分析系统/runs/court_coordinates.npy

最终坐标：
  角点1: (632, 456)
  角点2: (1283, 455)
  角点3: (1455, 994)
  角点4: (458, 990)
```
In order to better distinguish between the two athletes during tracking and division in the later stage, this project has added the definition of the center line of the field,
By manually selecting points, the center point of the entire court is determined, and the secondary center points are stored in the court_ciddles.npy file.

<div align="center">
<img width="479" height="267" alt="标定2" src="https://github.com/user-attachments/assets/c954ce9b-f64b-42b6-b685-d0dfb3fdbfbd" />
</div>

The calibration results of the lines are shown below.
```
已选第 1 个中线点：(567, 664)
已选第 2 个中线点：(1349, 659)

中线坐标已成功保存到本地：*************/羽毛球分析系统/runs/court_middles.npy

最终中线坐标：
  左端点：(567, 664)
  右端点：(1349, 659)
```
---
### 2.Player Identification（Player.py）
This module is based on YOLO object detection and ByteTrack tracking algorithm, and constructs an electronic fence with four point coordinates on the court to achieve accurate detection, identity division, and trajectory recording of players in badminton matches.


Main implementation:
- Automatically detect characters in videos and filter out distractions such as judges and viewers outside the venue through electronic fences.
- Stable tracking of players across frames, keeping IDs unique.
- Based on the automatic allocation of P1/P2 identities along the center line of the stadium, cross center saves are not switched.
- Export the player's motion trajectory as a CSV file for subsequent analysis.
  
<div align="center">
<img width="479" height="267" alt="人的识别" src="https://github.com/user-attachments/assets/bd662bcb-2e3d-464f-aba0-59d5f60c6a50" />
</div>

---
### 3.Player Speed Recognition（SpeedAndDiss.py）
Speed class is the kinematic data calculation core of the intelligent analysis system for badminton competitions. It receives the pixel coordinate trajectory output by the player tracking module, converts the pixel coordinates into real-world metric coordinates through homography matrix transformation, and then calculates the player's instantaneous speed, single frame movement distance, and cumulative running distance.

This module solves the most core problem in sports video analysis: how to restore real 3D sports data from 2D pixel images, providing a quantitative basis for subsequent physical fitness analysis and tactical statistics.

Main implementation:
- Pixel coordinates to real coordinates: Based on the calibration of four points on the field, precise conversion from pixels to meters is achieved through homography transformation.
- Instantaneous speed calculation: automatically calculates the player's movement speed per frame (unit: meters/second).
- Accumulated running distance statistics: real-time accumulation of the total running distance of players throughout the game.
- Speed smoothing processing: 3-frame sliding average filtering detects speed noise caused by jitter.
- Structured data export: Save speed and distance data as CSV files, supporting subsequent analysis.


<div align="center">
<img width="334" height="122" alt="速度1" src="https://github.com/user-attachments/assets/d894e144-fb02-4a6f-91a4-187beff724e9" />
</div>


---
### 4.Player Posture Recognition（Pose.py）
PoseDetector is the core module for human posture analysis in the intelligent analysis system for badminton competitions. It is based on the YOLO Pose human keypoint detection algorithm, achieving more accurate player positioning and quantitative analysis of body posture than traditional detection boxes.

Compared with the previous player tracking module, the biggest advantage of this module is that it directly uses the key points of the player's ankles as the positioning reference, completely solving the position judgment error caused by the center offset of the detection box. At the same time, it can quantitatively calculate the player's body tilt angle and leg extension, providing basic data for action recognition (killing, step saving, jumping, etc.).

Main implementation:
- Human keypoint detection: based on YOLO Pose to detect 17 human skeletal keypoints.
- High precision player positioning: using the center points of both ankles as the player's position, the accuracy is 60% higher than the center of the detection box.
- Electronic fence filtering: court boundary judgment logic that is completely consistent with the tracking module.
- Automatic identity classification: P1/P2 identity determination based on cross product method of stadium centerline.
- Attitude quantification calculation: automatically calculating two core indicators: body tilt angle and leg extension.
- Lightweight no rendering design: only for detection and calculation, without drawing any graphics, with extremely low performance loss.

<div align="center">
<img width="330" height="77" alt="姿势1" src="https://github.com/user-attachments/assets/00d5a05a-62cc-426f-bf49-ecf668592dbe" />
</div>

---
### 5.Mini Map Mapping（Map_chandi.py）
Mappengchangdi is the coordinate unified transformation center of the intelligent analysis system for badminton matches. It is based on homography transformation to achieve accurate mapping of video pixel coordinates to real stadium metric coordinates, and is the core bridge connecting front-end detection modules with back-end data analysis and small map visualization.


<div align="center">
<img width="204" height="364" alt="court_bg" src="https://github.com/user-attachments/assets/084654fa-f349-4ef0-ae9b-b857fccd0a32" />
</div>


The biggest innovation of this module is the original badminton height correction algorithm, which solves the industry pain point that traditional homography transformation is only applicable to flat targets. It can accurately project the coordinates of the shuttlecock flying in the air onto the ground of the court, achieving unified analysis of players and shuttlecocks in the same real coordinate system.

Main implementation:
- Universal coordinate mapping: Convert any pixel coordinate to the metric coordinates of a standard badminton singles court (0-7.1m wide, 0-15m long)
- Batch trajectory conversion: Convert the complete trajectory data output by the player tracking module in one go
- Unified interface design: using the same stadium coordinate input as other modules in the system, seamlessly integrated


<div align="center">
<img width="204" height="364" alt="映射" src="https://github.com/user-attachments/assets/e1bde98c-751e-4f89-a1dc-acda98a95134" />
</div>

---
## 📱System Integration
End to end real-time badminton game analysis system, integrating all core modules to achieve a complete closed-loop from video input to visualization of analysis results and data export.

### 1. Overall System Architecture
This system adopts a modular and layered design, breaking down complex analysis tasks into six independent and reusable functional modules. Through unified scheduling and data flow through the main program, a high cohesion and low coupling architecture is achieved.

Main implementation:
- Interactive stadium boundary and centerline automatic calibration.
- Real time player detection, tracking, and identity classification.
- Analysis of Body Tilt Angle and Leg Stretching of Players.
- High precision badminton detection and trajectory tracking based on TrackNet V3.
- Real time speed calculation and cumulative running distance statistics.
- Real time visualization of stadium top view small map.
- Overlay display of player movement trajectory and badminton flight trajectory.
- Video output with analysis results and structured CSV data export.

---
### 2. Path Configuration
The system adopts a unified path management mechanism, where all file paths are centrally configured to avoid hard coding scattered throughout the code.

```python
# 项目根目录（唯一需要根据本地环境修改的路径）
base_dir = "**************************************/羽毛球分析系统"

# 统一目录映射字典
folders = {
    "videos": f"{base_dir}/videos",    # 输入视频
    "runs": f"{base_dir}/runs",        # 中间文件
    "results": f"{base_dir}/results",  # 输出结果
}

# 自动创建所有不存在的目录
for path in folders.values():
    os.makedirs(path, exist_ok=True)

# 核心文件路径配置
video_path = f"{folders['videos']}/Video Project.mp4"       # 待分析视频
model_path = f"{base_dir}/yolov8n.pt"                       # YOLO检测模型
pose_model_path = f"{base_dir}/yolov8n-pose.pt"             # YOLO姿态模型
weights_path = f"{base_dir}/Track_Model/V3/model_best.pt"   # TrackNet羽毛球模型
```

Design advantages:
- Simply modify base_ir to adapt to different development environments.
- Automatically create directories to avoid running errors caused by non-existent directories.
- All paths are centrally managed for easy maintenance and modification.

---

### 3. Core Module Initialization
All modules use the exact same stadium coordinate system to ensure data consistency. The module initialization sequence follows the dependency relationship: first calibrate the site, and then initialize all modules that depend on the site coordinates.
```python
# 1. 场地标定模块（所有其他模块的基础）
find_chang = FindChang(video_path, runs_dir)
court_coords = find_chang.select_4points(force_reslect=True)  # 交互式选择4个角点
mid_coords = find_chang.MiddleLine(force_reslect=True)        # 自动生成中线

# 2. 球员检测跟踪模块
find_player = PlayerDetector(court_coords, mid_coords, model_path)
find_player.reset_tracker()  # 重置跟踪状态，避免历史数据污染

# 3. 坐标映射模块（小地图与真实坐标转换）
mapper = Mapping_changdi(court_coords)

# 4. 羽毛球检测模块（TrackNet V3）
bad_detector = ShuttleDetector(weights_path, max_speed=1500)

# 5. 球员姿态检测模块
pose_detector = PoseDetector(court_coords, mid_coords, pose_model_path)

# 6. 速度与跑动距离计算模块
speed_diss = Speed(court_coords, fps=30)  # 初始帧率30，后续会被视频实际帧率覆盖
```

Key parameter description:
- Force_rslect=True: interactively recalibrate the court every time it runs. If it has already been calibrated, changing it to False will automatically load the cached coordinates and improve the running speed.
- Max_steed=1500: The maximum pixel speed of badminton, used to filter out false positives in TrackNet.
- All modules receive court_comrds and mid_comrds as inputs, ensuring that the entire system uses a unified coordinate system.


---

### 4. Video Input/Output Configuration

#### 4.1 Video Input Configuration
```python
cap = cv2.VideoCapture(video_path)
fps = cap.get(cv2.CAP_PROP_FPS) or 30  # 获取视频实际帧率，获取失败则使用默认30fps
frame_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))   # 视频宽度
frame_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))  # 视频高度
```
#### 4.2 Video Output Configuration
```python
output_save_path = os.path.join(folders["results"], "badminton_analysis_output.mp4")
fourcc = cv2.VideoWriter_fourcc(*'mp4v')  # MP4编码格式
out = cv2.VideoWriter(output_save_path, fourcc, fps, (frame_w, frame_h))
```
#### 4.3 Display Window Configuration
```python
cv2.namedWindow("比赛预览", cv2.WINDOW_NORMAL)  # 创建可缩放窗口
cv2.resizeWindow("比赛预览", 1200, 700)         # 设置初始窗口大小
```

Design Notes:
- Create a scalable window using cv2.WINDOW∝RMAL for easy viewing on displays of different resolutions.
- The video output resolution is exactly the same as the input video, ensuring image quality.
- Automatically adapt video frame rate to avoid abnormal output video playback speed.

---
### 5. Design of Global State Cache
In order to avoid duplicate calculations and achieve cross frame data transfer, the system has designed the following global cache variables to store runtime state data.

|Variable Name | Type | Function | Design Details|
|---|---|-------|----|
|Trajectory history | dict | Store the complete historical trajectory of players | Format: {"P1": [(frame, x, y),...], "P2": [...]}|
|Latest_steed | dict | Cache the instantaneous speed of the player in the current frame | Update every frame to avoid duplicate speed data searches|
|Count_iss | dict | Cache the cumulative running distance of the player in the current frame | Update every frame for display on the left panel|
|Shuttle_trajectory | list | Store the last 5 trajectory points of badminton | Keep only the last 5 points to avoid cluttered images|
|Frame_idx | int | Global frame counter | Starting from 0, increments by 1 for each processed frame, used for trajectory recording|

---

### 6. Main Loop Core Execution Process
The main loop is the heart of the system, processing the video frame by frame in the order of detection, calculation, rendering, and output until the video ends or the user presses the ESC key to exit.

```python
while cap.isOpened():
    ret, frame = cap.read()
    if not ret:
        break  # 视频读取完毕，退出循环
    
    # ======================
    # 步骤1：数据准备
    # ======================
    clean_frame = frame.copy()  # 创建干净帧用于检测，避免可视化绘制影响检测精度
    
    # ======================
    # 步骤2：并行执行所有检测任务
    # ======================
    players = find_player.track_frame(clean_frame, frame_idx)  # 球员跟踪
    current_point, bad_trajectories = bad_detector.detect(clean_frame, fps)  # 羽毛球检测
    pose_keypoints = pose_detector.detect_pose_frame(clean_frame)  # 姿态检测
    
    # ======================
    # 步骤3：速度与距离计算
    # ======================
    speed_diss.set_trajectories(trajectory_history)
    speed_diss.calculate_speed()
    
    # 查找当前帧对应的速度数据（速度计算基于相邻帧，所以frame_idx对应速度数据中的frame_idx-1）
    for label in ["P1", "P2"]:
        for s in reversed(speed_diss.speed_data.get(label, [])):
            if s["frame"] <= frame_idx:
                latest_speed[label] = s["speed_mps"]
                count_diss[label] = s["total_dist_m"]
                break  # 找到最新的一帧数据后立即退出循环
    
    # 获取当前帧姿态数据
    ang1, str1 = pose_detector.pose_data["P1"]
    ang2, str2 = pose_detector.pose_data["P2"]
    
    # ======================
    # 步骤4：可视化渲染
    # ======================
    # 4.1 绘制基础球场元素
    cv2.polylines(frame, [court_coords.astype(np.int32).reshape(-1, 1, 2)], True, (255, 0, 0), 3)
    cv2.line(frame, p_mid1, p_mid2, (0, 255, 255), 2, cv2.LINE_AA)
    cv2.putText(frame, "NET-MIDDLE", (p_mid1[0] + 10, p_mid1[1] - 10), 
                cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 255, 255), 2)
    
    # 4.2 绘制左侧信息面板
    draw_info_panel(frame, latest_speed, count_diss, ang1, str1, ang2, str2)
    
    # 4.3 绘制球员历史轨迹
    draw_player_trajectories(frame, trajectory_history)
    
    # 4.4 绘制球员检测框与脚部中心点
    draw_player_boxes(frame, players, trajectory_history)
    
    # 4.5 绘制右上角小地图
    draw_minimap(frame, mapper, trajectory_history, current_point)
    
    # 4.6 绘制球员姿态骨架
    draw_pose_skeleton(frame, pose_keypoints)
    
    # 4.7 绘制羽毛球轨迹
    draw_shuttle_trajectory(frame, current_point, shuttle_trajectory)
    
    # ======================
    # 步骤5：输出与显示
    # ======================
    out.write(frame)  # 写入输出视频
    cv2.imshow("比赛预览", frame)  # 显示画面
    
    # 处理键盘事件：按下ESC键退出
    if cv2.waitKey(1) & 0xFF == 27:
        break
    
    frame_idx += 1  # 帧计数器自增

```
Key design details:
- Clean frame mechanism: Create clean_frame for all detection tasks to avoid lines and text drawn on the original frame affecting detection accuracy.
- Reverse search for speed data: Speed data is stored by frame, and reversed is used to search from back to front, finding the first data less than or equal to the current frame_idx to ensure obtaining the latest valid speed.
- Modular rendering: Breaking down complex rendering logic into multiple independent functions (merged into the main process for simplicity in the documentation) to improve code readability and maintainability.


---

### 7. Detailed Design of Visual Interface
The system adopts a layered visualization design, drawing different types of information on different layers to ensure a clear and easy to read interface.
#### 7.1 Color Coding Specification

|Element | Color Value (BGR) | Description|
|---|---|---|
|Stadium boundary | (255, 0, 0) | Blue|
|Net center line | (0, 255, 255) | Yellow|
|P1 player | (0, 255, 0) | Green|
|P2 player | (0, 165, 255) | Orange|
|Badminton | (0,255) | Red|
|Information panel background | (0,0,0) | Black semi transparent|

#### 7.2 Left Side Information Panel
```python
# 半透明黑色背景
cv2.rectangle(frame, (10, 10), (380, 450), (0, 0, 0), -1)

# P1数据（绿色）
cv2.putText(frame, f"P1", (20, 40), cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 255, 0), 2)
cv2.putText(frame, f"Speed: {latest_speed['P1']:.1f} m/s", (20, 80), cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 255, 0), 2)
cv2.putText(frame, f"CDist: {count_diss['P1']:.1f} m", (20, 120), cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 255, 0), 2)
cv2.putText(frame, f"Body Angle: {ang1:.0f}°", (20, 160), cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 255, 0), 2)
cv2.putText(frame, f"Leg Stretch Ratio: {str1:.1f}", (20, 200), cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 255, 0), 2)

# P2数据（橙色）
cv2.putText(frame, f"P2", (20, 240), cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 165, 255), 2)
# ... 与P1格式相同
```
#### 7.3 Player Trajectory Visualization
```python
# 只显示最近8个轨迹点，避免画面杂乱
for label in ["P1", "P2"]:
    color = (0, 255, 0) if label == "P1" else (0, 165, 255)
    for (f, x, y) in trajectory_history[label][-8:]:
        cv2.circle(frame, (int(x), int(y)), 3, color, -1)
```
#### 7.4 Visualization of Badminton Trajectory
```python
if current_point is not None:
    shuttle_trajectory.append(current_point)
    if len(shuttle_trajectory) > 5:
        shuttle_trajectory.pop(0)  # 只保留最近5个点
    
    # 渐变线条效果：越新的点线条越粗
    n = len(shuttle_trajectory)
    for i in range(n - 1):
        pt1 = shuttle_trajectory[i]
        pt2 = shuttle_trajectory[i + 1]
        thickness = int(1 + (i / n) * 5)  # 线条粗细从1到6渐变
        cv2.line(frame, pt1, pt2, (0, 0, 255), thickness, cv2.LINE_AA)
    
    cv2.circle(frame, current_point, 4, (0, 0, 255), -1)  # 当前羽毛球位置
```

#### 7.5 Small Map Visualization
```python
mini_map = court_bg.copy()
MINIMAP_X = frame.shape[1] - MINIMAP_W - 20  # 右上角位置
MINIMAP_Y = 20

# 转换球员轨迹到真实坐标
mapper.trajectories_in(trajectory_history)
mapped_traj = mapper.track_mapping()

for label in ["P1", "P2"]:
    if label not in mapped_traj: continue
    color = (0, 255, 0) if label == "P1" else (0, 165, 255)
    
    # 绘制轨迹点
    for (f, rx, ry) in mapped_traj[label]:
        # 真实坐标转小地图像素坐标
        px = int(5 + (rx / 7.1) * (MINIMAP_W - 10))
        py = int(5 + (ry / 15.0) * (MINIMAP_H - 10))
        cv2.circle(mini_map, (px, py), 2, color, -1)
    
    # 绘制当前位置（大圆点）
    if len(mapped_traj[label]) > 0:
        f, rx, ry = mapped_traj[label][-1]
        px = int(5 + (rx / 7.1) * (MINIMAP_W - 10))
        py = int(5 + (ry / 15.0) * (MINIMAP_H - 10))
        cv2.circle(mini_map, (px, py), 6, color, -1)
        cv2.putText(mini_map, label, (px + 8, py + 4), cv2.FONT_HERSHEY_SIMPLEX, 0.4, color, 1)

# 将小地图叠加到主画面
frame[MINIMAP_Y:MINIMAP_Y + MINIMAP_H, MINIMAP_X:MINIMAP_X + MINIMAP_W] = mini_map
```
---
### 8. Data Export and Persistence
After the program runs, it will automatically export the following three types of data for convenient offline analysis and report generation.
#### 8.1 Player Trajectory Data
```python
find_player.save_trajectories(folders["results"])
```
- Output files: P1_trainjection. csv, P2_trainjection.csv.
- Format: frame, x, y (pixel coordinates).

#### 8.2 Speed and Distance Data
```python
speed_diss.save_speed_data(folders["results"])
```
- Output files: P1_Speed_data.csv, P2_Speed_data.csv.
- Format: frame, speed_cps, dist_m, total d_dist_m.

#### 8.3 Analysis Results Video
- Output file: badminton.analysis_output.mp4.
- Content: A complete analysis video containing all visual elements.

<div align="center">
<img width="474" height="265" alt="first" src="https://github.com/user-attachments/assets/79217515-f977-43d3-b544-2f77b7e095c7" />
</div>

---
## 9. Key Performance Optimization Points
In order to ensure the real-time operation of the system, the following targeted performance optimizations have been made in the code:
- Clean frame detection: avoid visual rendering affecting detection accuracy, while reducing unnecessary pixel operations.
- Trajectory length limit: Player trajectories only display the last 8 points, while badminton trajectories only display the last 5 points, significantly reducing drawing costs.
- Cache mechanism: The homography matrix is only calculated once, and the speed data is quickly retrieved using reverse lookup to obtain the latest value.
- Lightweight model selection: All YOLO nano models are used to maximize running speed while ensuring accuracy.
- Disable redundant output: Set verbose=False for all YOLO calls to avoid console output affecting performance.
- Batch computing: using NumPy vectorization operations instead of Python loops to improve speed and computational efficiency.

---
## 🌊 Future Improvements
- Optimizing the trajectory estimation of badminton, the current binomial polynomial fitting is still unstable, and the recognition effect of badminton is still not ideal. There is still a lot of room for improvement in optimization.
- Some related sports professional issues still need further improvement.
- The mapping of badminton on the current mini map needs further implementation.


--- 
## 🛫 How To Operate
Just run Analysis. py directly.

---  
## 😃 作者
**Even Jia**  
| 机器学习 | 数据挖掘 | 神经网络 | 人工智能 |

---
Thank you very much to the author who provided ideas. If you have any questions, please feel free to contact me🫡

E-mail:15832120175@163.com






