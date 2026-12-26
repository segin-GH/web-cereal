// Prints about 750 log lines per second for Cereal's plotter. See README.md.
// It needs no wiring: the signals are made up, and the timing is real.
#include <math.h>
#include <stdio.h>
#include <stdlib.h>

#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#define TICK_MS 2
#define TWO_PI 6.2831853f

// 500 per second: a 2 Hz wave, the same with noise, and the noise filtered out.
static void print_wave(int tick)
{
    static float smooth;
    float wave = sinf(TWO_PI * 2 * (tick % 500) * TICK_MS / 1000.0f);
    float noisy = wave + (rand() % 1000 - 500) / 1000.0f;
    smooth += 0.1f * (noisy - smooth);
    printf("wave:%.3f noisy:%.3f smooth:%.3f\n", wave, noisy, smooth);
}

// 100 per second: a motor that overshoots each time its target speed changes.
static void print_motor(int tick)
{
    static float speed, change;
    const float dt = 0.01f;
    float target = (tick / 1000) % 2 ? 1500 : 500;
    change += (60 * (target - speed) - 4 * change) * dt;
    speed += change * dt;
    ESP_LOGI("motor", "control target=%.0f rpm, speed=%.0f rpm", target, speed);
}

// 100 per second: a point that draws a figure when x and y are combined.
static void print_beam(int tick)
{
    float angle = TWO_PI * (tick % 1000) / 1000;
    ESP_LOGI("beam", "point x=%.3f mm, y=%.3f mm", sinf(3 * angle), sinf(2 * angle));
}

// 50 per second: how long the last pass took, measured by the chip.
static void print_timing(int micros)
{
    ESP_LOGI("timing", "last pass took=%d us", micros);
}

void app_main(void)
{
    TickType_t wake = xTaskGetTickCount();
    int micros = 0;

    for (int tick = 0;; tick++) {
        int64_t start = esp_timer_get_time();
        print_wave(tick);
        // Each in another pass, so that no pass has to print everything.
        if (tick % 5 == 1) print_motor(tick);
        if (tick % 5 == 3) print_beam(tick);
        if (tick % 10 == 0) print_timing(micros);
        micros = (int)(esp_timer_get_time() - start);
        vTaskDelayUntil(&wake, pdMS_TO_TICKS(TICK_MS));
    }
}
